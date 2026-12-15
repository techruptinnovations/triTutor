import { getClearSessionCookieOptions, SESSION_COOKIE_NAME } from "@/server/auth";
import { jsonOk } from "@/server/errors";

export async function POST() {
  const res = jsonOk({ loggedOut: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", getClearSessionCookieOptions());
  return res;
}
