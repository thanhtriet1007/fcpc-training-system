"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, ExternalLink, Plus, Swords, Trash2 } from "lucide-react";
import { apiFetch, getDmojRankColor } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface ArticleItem {
  id: number;
  title: string;
  url: string;
  source: string;
  language: string;
  difficulty: number;
  is_curated: boolean;
}

interface TopicItem {
  slug: string;
  name: string;
  name_vi: string;
  level: string;
  raw_tags: string[];
  articles: ArticleItem[];
  mastery: {
    ability_estimate: number;
    heat_score: number;
    solved_count: number;
    attempted_count: number;
    diagnosis: string | null;
  } | null;
}

const SOURCE_LABELS: Record<string, string> = {
  vnoi_wiki: "VNOI Wiki",
  cp_algos: "CP-Algorithms",
  usaco_guide: "USACO Guide",
  cf_edu: "CF EDU",
  custom: "Cá nhân",
};

export default function TopicsPage() {
  const { user } = useAuth();
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [langFilter, setLangFilter] = useState<"all" | "vi" | "en">("all");
  const [search, setSearch] = useState("");
  const [addingFor, setAddingFor] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newLang, setNewLang] = useState("vi");

  const load = useCallback(async () => {
    const res = await apiFetch<{ topics: TopicItem[] }>("/api/topics");
    setTopics(res.topics);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load, user]);

  const addArticle = async (e: React.FormEvent, slug: string) => {
    e.preventDefault();
    await apiFetch(`/api/topics/${slug}/articles`, {
      method: "POST",
      body: JSON.stringify({ title: newTitle, url: newUrl, language: newLang, difficulty: 2 }),
    });
    setNewTitle("");
    setNewUrl("");
    setAddingFor(null);
    await load();
  };

  const deleteArticle = async (id: number) => {
    await apiFetch(`/api/topics/articles/${id}`, { method: "DELETE" });
    await load();
  };

  const filtered = topics.filter((t) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      t.name.toLowerCase().includes(q) ||
      t.name_vi.toLowerCase().includes(q) ||
      t.raw_tags.some((r) => r.toLowerCase().includes(q)) ||
      t.articles.some((a) => a.title.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-primary25)] pb-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <BookOpen size={20} className="text-[#5ce1e6]" />
            Topic Knowledge Hub (Kho Tài Liệu Thuật Toán)
          </h1>
          <p className="text-xs text-[var(--color-primary50)]">
            Tra cứu nhanh bài viết từ VNOI Wiki, CP-Algorithms, USACO Guide, Codeforces EDU theo từng chủ đề.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm chủ đề (vd: dp, segtree, lca)..."
            className="dmoj-input text-xs w-56"
          />
          <select
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value as "all" | "vi" | "en")}
            className="dmoj-input text-xs"
          >
            <option value="all">Tất cả ngôn ngữ</option>
            <option value="vi">Tiếng Việt (VNOI)</option>
            <option value="en">English (CP-Algo / USACO)</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((t) => {
          const arts = t.articles.filter((a) => langFilter === "all" || a.language === langFilter);
          return (
            <div key={t.slug} id={t.slug} className="dmoj-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2 border-b border-[var(--color-primary25)] pb-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-bold text-[15px]">{t.name_vi}</h2>
                    <span className="px-1.5 py-0.5 text-[10px] uppercase font-bold rounded bg-[var(--color-primary10)] text-[var(--color-primary66)]">
                      {t.level}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--color-primary50)]">{t.name}</div>
                </div>
                {t.mastery && (
                  <div className="text-right text-xs">
                    <div
                      className="font-bold"
                      style={{ color: getDmojRankColor(t.mastery.ability_estimate) }}
                    >
                      Est: {Math.round(t.mastery.ability_estimate)}
                    </div>
                    <div className="text-[11px] text-[var(--color-primary50)]">
                      Heat {t.mastery.heat_score}/100 · {t.mastery.solved_count} AC
                    </div>
                  </div>
                )}
              </div>

              <ul className="space-y-1.5 text-[13px]">
                {arts.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2">
                    <a
                      href={a.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 hover:underline truncate"
                    >
                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded dmoj-badge-info shrink-0">
                        {SOURCE_LABELS[a.source] || a.source}
                      </span>
                      <span className="truncate">{a.title}</span>
                      <ExternalLink size={12} className="shrink-0" />
                    </a>
                    {!a.is_curated && (
                      <button
                        type="button"
                        onClick={() => deleteArticle(a.id)}
                        className="text-rose-400 hover:text-rose-300 p-1"
                        title="Xóa link cá nhân"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </li>
                ))}
                {arts.length === 0 && (
                  <li className="text-xs text-[var(--color-primary50)]">
                    Không có bài viết khớp bộ lọc ngôn ngữ này.
                  </li>
                )}
              </ul>

              {addingFor === t.slug && (
                <form onSubmit={(e) => addArticle(e, t.slug)} className="dmoj-panel p-2.5 space-y-2 text-xs">
                  <input
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Tiêu đề bài viết / Notion note..."
                    className="dmoj-input w-full"
                  />
                  <div className="flex gap-2">
                    <input
                      required
                      type="url"
                      value={newUrl}
                      onChange={(e) => setNewUrl(e.target.value)}
                      placeholder="https://..."
                      className="dmoj-input flex-1"
                    />
                    <select value={newLang} onChange={(e) => setNewLang(e.target.value)} className="dmoj-input">
                      <option value="vi">VI</option>
                      <option value="en">EN</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <button type="submit" className="dmoj-btn dmoj-btn-primary text-xs py-1">Lưu</button>
                    <button type="button" onClick={() => setAddingFor(null)} className="dmoj-btn text-xs py-1">Hủy</button>
                  </div>
                </form>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--color-primary25)] text-xs">
                <div className="flex items-center gap-3">
                  <Link href={`/problems?topic=${t.slug}`} className="font-semibold">
                    Xem bài tập →
                  </Link>
                  <Link
                    href={`/virtual?topic=${t.slug}`}
                    className="inline-flex items-center gap-1 font-semibold"
                  >
                    <Swords size={12} /> Tạo Mashup
                  </Link>
                </div>
                {user && (
                  <button
                    type="button"
                    onClick={() => setAddingFor(addingFor === t.slug ? null : t.slug)}
                    className="inline-flex items-center gap-1 text-[var(--color-primary50)] hover:text-[var(--color-primary90)]"
                  >
                    <Plus size={12} /> Thêm link note
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
