import { site } from "@/lib/content";

export function ArtistName() {
  return <span className="artist-name">{site.artist}<span lang="en">{site.suffix}</span></span>;
}
