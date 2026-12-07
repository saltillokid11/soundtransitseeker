import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sound Transit Seeker — Whidbey ↔ Seattle",
    short_name: "TransitSeeker",
    description:
      "Live multimodal trip planner for Whidbey Island ↔ Seattle: Island Transit Route 1, WSF Clinton/Mukilteo Ferry, Sounder N Line, and Community Transit 117 + Link.",
    start_url: "/",
    display: "standalone",
    background_color: "#08121e",
    theme_color: "#08121e",
    orientation: "portrait",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
