"use client";

import {usePathname, useRouter} from "next/navigation";
import {useEffect} from "react";
import {LuHouse, LuPlus, LuSettings, LuSparkles, LuWine} from "react-icons/lu";

const ITEMS = [
    {path: "/home", name: "홈", icon: LuHouse},
    {path: "/drinks", name: "술장", icon: LuWine},
    {path: "/record/new", name: "기록하기", icon: LuPlus, floating: true},
    {path: "/recommend", name: "추천", icon: LuSparkles},
    {path: "/settings", name: "설정", icon: LuSettings},
];

// 탭 첫 화면 (앱의 안드로이드 뒤로 규칙과 같게 — app/src/links.ts TAB_ROOTS)
export const TAB_ROOTS = ITEMS.filter((i) => !i.floating).map((i) => i.path);
// 하단 메뉴 높이 (시스템 바 위). 본문은 이만큼 + 시스템 바만큼 아래를 비운다
export const BAR_H = 62;
export const BOTTOMBAR_SPACE = "pb-[calc(var(--safe-bottom)+62px+20px)]";

/**
 * 화면 바닥에 붙은 하단 메뉴. 시스템 바(제스처·소프트 버튼) 높이만큼 안쪽을 비워 그 위에 버튼을 놓는다.
 * 브라우저는 env(safe-area-inset-bottom), 술고래 앱은 --app-safe-bottom (globals.css --safe-bottom)
 */
export function BottomBar() {
    const router = useRouter();
    const pathname = usePathname();
    useEffect(() => { ITEMS.forEach((i) => router.prefetch(i.path)); }, [router]);

    return (
        <nav aria-label="메뉴" className="fixed inset-x-0 bottom-0 z-30 night night-bar border-t border-line pb-[var(--safe-bottom)]
                                          shadow-[0_-8px_24px_rgba(10,14,28,0.18)]">
            <div className="max-w-[560px] mx-auto grid grid-cols-5 h-[62px] px-2">
                {ITEMS.map((item) => {
                    const active = item.floating ? pathname.startsWith("/record") : pathname === item.path ||
                        (item.path !== "/home" && pathname.startsWith(item.path + "/"));
                    return (
                        <button key={item.path} onClick={() => router.push(item.path)} aria-label={item.name}
                                aria-current={active ? "page" : undefined}
                                className={`flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors active:scale-95
                                            ${active ? "text-accent-text" : "text-ink3 sm:hover:text-ink"}`}>
                            {item.floating ? (
                                <span className="flex items-center justify-center w-12 h-12 rounded-2xl bg-accent text-on-accent
                                                 shadow-[0_6px_18px_-4px_rgba(142,31,58,.9)]">
                                    <item.icon size={24}/>
                                </span>
                            ) : (
                                <>
                                    <span className={`flex items-center justify-center w-14 h-8 rounded-full transition-colors
                                                      ${active ? "bg-accent-soft" : ""}`}>
                                        <item.icon size={21}/>
                                    </span>
                                    <span className="text-[10.5px] font-semibold leading-none">{item.name}</span>
                                </>
                            )}
                        </button>
                    );
                })}
            </div>
        </nav>
    );
}
