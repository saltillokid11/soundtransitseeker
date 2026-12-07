import { NextResponse } from "next/server";
import { getCorridorLiveStatus } from "@/lib/corridorStatus";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getCorridorLiveStatus();
    return NextResponse.json(status);
  } catch (err) {
    console.error("Failed to fetch corridor status:", err);
    return NextResponse.json(
      { error: "Unable to load live transit status" },
      { status: 500 }
    );
  }
}
