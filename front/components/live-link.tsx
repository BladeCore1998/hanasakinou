import { Radio } from "lucide-react";
import { site } from "@/lib/content";

export function LiveLink() {
  return (
    <a href={site.liveUrl} target="_blank" rel="noopener noreferrer"
      className="button primary" title="在新标签页打开哔哩哔哩直播间">
      <Radio size={19} aria-hidden="true" />进入直播间
    </a>
  );
}
