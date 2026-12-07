import { NextRequest, NextResponse } from "next/server";
import { planMultimodalTrip } from "@/lib/planner";
import { PlanRequest } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<PlanRequest>;
    if (!body.origin || !body.destination) {
      return NextResponse.json(
        { error: "origin and destination are required" },
        { status: 400 }
      );
    }

    const planReq: PlanRequest = {
      origin: body.origin,
      destination: body.destination,
      mode: body.mode === "driving" ? "driving" : "transit",
      timeMode:
        body.timeMode === "arrive-by" || body.timeMode === "depart-at"
          ? body.timeMode
          : "leave-now",
      targetTime: typeof body.targetTime === "number" ? body.targetTime : undefined,
      preferredParkAndRideId: body.preferredParkAndRideId,
      extraFerryBackupMinutes:
        typeof body.extraFerryBackupMinutes === "number" && body.extraFerryBackupMinutes >= 0
          ? body.extraFerryBackupMinutes
          : 0,
    };

    const plan = await planMultimodalTrip(planReq);
    return NextResponse.json(plan);
  } catch (err) {
    console.error("Trip planning error:", err);
    return NextResponse.json(
      { error: "Failed to calculate multimodal route" },
      { status: 500 }
    );
  }
}
