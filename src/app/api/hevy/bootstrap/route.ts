import {
  fetchPinnedNotes,
  fetchRecentWorkouts,
  fetchRoutines,
  fetchUserInfo,
} from "@/lib/hevy-client";
import { withHevy } from "@/lib/hevy-route";
import { BootstrapPayload } from "@/lib/types";

export async function GET() {
  return withHevy(async (token): Promise<BootstrapPayload> => {
    const [user, routines, recentWorkouts, pinnedNotes] = await Promise.all([
      fetchUserInfo(token),
      fetchRoutines(token),
      fetchRecentWorkouts(token),
      // Setup notes are a bonus. The plan works without them.
      fetchPinnedNotes(token).catch(() => []),
    ]);
    return {
      mode: "live",
      user,
      routines: routines.routines,
      routinesTruncated: routines.truncated,
      recentWorkouts,
      pinnedNotes,
    };
  });
}
