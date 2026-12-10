import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "White Christmas",
  description: "크리스털 장식에 뜨개 글씨로 마음을 남기는 크리스마스 트리",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>{children}</body></html>;
}
