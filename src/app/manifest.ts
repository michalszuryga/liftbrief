import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LiftBrief for Hevy",
    short_name: "LiftBrief",
    description:
      "Works out today's weight and reps from your last workouts and loads them into your Hevy routine.",
    start_url: "/",
    display: "standalone",
    background_color: "#f1f3f4",
    theme_color: "#f1f3f4",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
