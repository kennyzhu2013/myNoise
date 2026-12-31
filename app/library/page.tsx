import type { Metadata } from "next";
import { LibraryPanels } from "@/components/library-panels";

export const metadata: Metadata = {
  title: "我的声境",
  description: "收藏、命名混音、最近播放，以及本地数据的导入导出。",
};

export default function LibraryPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
      <p className="font-display text-sm tracking-[0.16em] text-primary">Library</p>
      <h1 className="mt-2 text-4xl">我的声境</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">这些记录只留在这台设备的浏览器里。清除站点数据之后就会消失。</p>
      <div className="mt-8">
        <LibraryPanels />
      </div>
    </div>
  );
}
