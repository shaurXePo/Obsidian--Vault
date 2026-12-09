import { NextResponse, type NextRequest } from "next/server";
import { getBrain } from "@/lib/brain";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q") ?? "";
  return NextResponse.json({ hits: (await getBrain()).search(q.slice(0, 500), 20) });
}
