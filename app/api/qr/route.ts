import { NextResponse, type NextRequest } from "next/server";
import QRCode from "qrcode";
import { INVITE_RE, publicOrigin } from "@/server/http";

export const dynamic = "force-dynamic";

/** Locally generated QR code for an invite link (no third-party QR service). */
export async function GET(req: NextRequest) {
  const invite = req.nextUrl.searchParams.get("invite") ?? "";
  if (!INVITE_RE.test(invite)) return new NextResponse("Not found", { status: 404 });
  const svg = await QRCode.toString(`${publicOrigin(req)}/r/${invite}`, {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#17171a", light: "#f4efe4" },
  });
  return new NextResponse(svg, {
    headers: {
      "content-type": "image/svg+xml",
      "cache-control": "private, max-age=3600",
      "x-robots-tag": "noindex",
    },
  });
}
