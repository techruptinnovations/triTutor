import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@/lib/env";

export interface SignedUploadTarget {
  uploadUrl: string;
  bucket: string;
  key: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface SignedDownloadTarget {
  url: string;
  expiresAt: string;
}

export interface StorageProvider {
  readonly bucket: string;
  createPresignedUpload(params: {
    key: string;
    contentType: string;
    expiresInSec?: number;
  }): Promise<SignedUploadTarget>;
  createPresignedDownload(params: {
    key: string;
    expiresInSec?: number;
  }): Promise<SignedDownloadTarget>;
  putBuffer(params: { key: string; body: Buffer; contentType: string }): Promise<void>;
  getBuffer(key: string): Promise<Buffer>;
  downloadToFile(key: string, destPath: string): Promise<void>;
  headObject(key: string): Promise<{ exists: boolean; sizeBytes?: number }>;
  deleteObject(key: string): Promise<void>;
}

function signLocalPath(key: string, expiresAtEpoch: number): string {
  return crypto
    .createHmac("sha256", env.authSecret)
    .update(`${key}:${expiresAtEpoch}`)
    .digest("hex");
}

export function verifyLocalSignature(key: string, exp: number, sig: string): boolean {
  if (Date.now() > exp * 1000) return false;
  const expected = signLocalPath(key, exp);
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}

class LocalPrivateStorage implements StorageProvider {
  public readonly bucket = env.storage.bucket;

  private resolveSafePath(key: string): string {
    const clean = key.replace(/^\/+/, "").replace(/\.\./g, "_");
    const target = path.resolve(env.storage.localDir, clean);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    return target;
  }

  async createPresignedUpload(params: {
    key: string;
    contentType: string;
    expiresInSec?: number;
  }): Promise<SignedUploadTarget> {
    const ttl = params.expiresInSec ?? 900;
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const sig = signLocalPath(params.key, exp);
    const baseUrl = env.storage.publicUrl || env.appUrl;
    return {
      uploadUrl: `${baseUrl}/api/internal/storage?key=${encodeURIComponent(params.key)}&exp=${exp}&sig=${sig}`,
      bucket: this.bucket,
      key: params.key,
      headers: { "Content-Type": params.contentType },
      expiresAt: new Date(exp * 1000).toISOString()
    };
  }

  async createPresignedDownload(params: {
    key: string;
    expiresInSec?: number;
  }): Promise<SignedDownloadTarget> {
    const ttl = params.expiresInSec ?? 300;
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const sig = signLocalPath(params.key, exp);
    const baseUrl = env.storage.publicUrl || env.appUrl;
    return {
      url: `${baseUrl}/api/internal/storage?key=${encodeURIComponent(params.key)}&exp=${exp}&sig=${sig}`,
      expiresAt: new Date(exp * 1000).toISOString()
    };
  }

  async putBuffer(params: { key: string; body: Buffer }): Promise<void> {
    fs.writeFileSync(this.resolveSafePath(params.key), params.body);
  }

  async getBuffer(key: string): Promise<Buffer> {
    return fs.readFileSync(this.resolveSafePath(key));
  }

  async downloadToFile(key: string, destPath: string): Promise<void> {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(this.resolveSafePath(key), destPath);
  }

  async headObject(key: string): Promise<{ exists: boolean; sizeBytes?: number }> {
    const p = this.resolveSafePath(key);
    if (!fs.existsSync(p)) return { exists: false };
    return { exists: true, sizeBytes: fs.statSync(p).size };
  }

  async deleteObject(key: string): Promise<void> {
    const p = this.resolveSafePath(key);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

class S3PrivateStorage implements StorageProvider {
  public readonly bucket = env.storage.bucket;
  private readonly client: S3Client;

  constructor() {
    this.client = new S3Client({
      region: env.storage.region,
      endpoint: env.storage.endpoint,
      forcePathStyle: Boolean(env.storage.endpoint),
      credentials: {
        accessKeyId: env.storage.accessKeyId,
        secretAccessKey: env.storage.secretAccessKey
      }
    });
  }

  async createPresignedUpload(params: {
    key: string;
    contentType: string;
    expiresInSec?: number;
  }): Promise<SignedUploadTarget> {
    const ttl = params.expiresInSec ?? 900;
    const cmd = new PutObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
      ContentType: params.contentType,
      ServerSideEncryption: "AES256"
    });
    const uploadUrl = await getSignedUrl(this.client, cmd, { expiresIn: ttl });
    return {
      uploadUrl,
      bucket: this.bucket,
      key: params.key,
      headers: { "Content-Type": params.contentType },
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString()
    };
  }

  async createPresignedDownload(params: {
    key: string;
    expiresInSec?: number;
  }): Promise<SignedDownloadTarget> {
    const ttl = params.expiresInSec ?? 300;
    const url = await getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: params.key }),
      { expiresIn: ttl }
    );
    return { url, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
  }

  async putBuffer(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: params.key,
        Body: params.body,
        ContentType: params.contentType,
        ServerSideEncryption: "AES256"
      })
    );
  }

  async getBuffer(key: string): Promise<Buffer> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    const bytes = await res.Body?.transformToByteArray();
    return Buffer.from(bytes ?? []);
  }

  async downloadToFile(key: string, destPath: string): Promise<void> {
    const buf = await this.getBuffer(key);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, buf);
  }

  async headObject(key: string): Promise<{ exists: boolean; sizeBytes?: number }> {
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { exists: true, sizeBytes: head.ContentLength };
    } catch {
      return { exists: false };
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

let cachedStorage: StorageProvider | null = null;

export function getPrivateStorage(): StorageProvider {
  if (!cachedStorage) {
    const hasS3Creds =
      env.storage.provider === "s3" &&
      Boolean(env.storage.accessKeyId) &&
      Boolean(env.storage.secretAccessKey);
    cachedStorage = hasS3Creds ? new S3PrivateStorage() : new LocalPrivateStorage();
  }
  return cachedStorage;
}
