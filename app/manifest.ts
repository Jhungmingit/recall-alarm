import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RecallAlarm",
    short_name: "RecallAlarm",
    description:
      "The alarm that only stops when you prove you remember. Pass a quiz on yesterday's words, then tick off everything you need before you leave.",
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
