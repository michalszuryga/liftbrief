import { LiftBriefApp } from "@/components/LiftBriefApp";
import { isHevyOAuthConfigured, readSessionFromCookies } from "@/lib/auth";

const AUTH_ERRORS: Record<string, string> = {
  access_denied:
    "You did not connect Hevy, so nothing was shared. You can still look around with sample data.",
  invalid_state: "That sign-in link had expired. Please try again.",
  not_configured: "Hevy sign-in is not set up on this server yet. The sample data works.",
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ auth_error?: string | string[] }>;
}) {
  const code = [(await searchParams).auth_error].flat()[0];
  return (
    <LiftBriefApp
      signedIn={Boolean(await readSessionFromCookies())}
      canConnect={isHevyOAuthConfigured()}
      initialError={
        code
          ? AUTH_ERRORS[code] ?? "Hevy sign-in did not finish. Please try again."
          : null
      }
    />
  );
}
