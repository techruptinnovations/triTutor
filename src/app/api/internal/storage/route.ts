import { NextRequest, NextResponse } from "next/server";
import { getPrivateStorage, verifyLocalSignature } from "@/server/storage";

export async function PUT(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const key = searchParams.get("key") || "";
  const exp = Number(searchParams.get("exp") || 0);
  const sig = searchParams.get("sig") || "";

  if (!key || !sig || !verifyLocalSignature(key, exp, sig)) {
    return NextResponse.json({ ok: false, error: "Invalid or expired upload signature." }, { status: 403 });
  }
  const buf = Buffer.from(await req.arrayBuffer());
  await getPrivateStorage().putBuffer({
    key,
    body: buf,
    contentType: req.headers.get("content-type") || "application/octet-stream"
  });
  return NextResponse.json({ ok: true, key, sizeBytes: buf.length });
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const key = searchParams.get("key") || "";
  const exp = Number(searchParams.get("exp") || 0);
  const sig = searchParams.get("sig") || "";

  if (!key || !sig || !verifyLocalSignature(key, exp, sig)) {
    return NextResponse.json({ ok: false, error: "Invalid or expired download signature." }, { status: 403 });
  }
  const storage = getPrivateStorage();
  const head = await storage.headObject(key);
  if (!head.exists) {
    return NextResponse.json({ ok: false, error: "Object not found." }, { status: 404 });
  }
  const buf = await storage.getBuffer(key);
  const ext = key.toLowerCase().endsWith(".jpg") || key.toLowerCase().endsWith(".jpeg")
    ? "image/jpeg"
    : key.toLowerCase().endsWith(".png")
      ? "image/png"
      : "video/mp4";

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": ext,
      "Cache-Control": "private, max-age=300"
    }
  });
}
