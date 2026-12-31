"use client";

import dynamic from "next/dynamic";

export const AuthorChip = dynamic(() => import("@/components/author-chip").then(module => module.AuthorChip));
export const RawHtmlPostFrame = dynamic(() => import("@/components/raw-html-post-frame").then(module => module.RawHtmlPostFrame));
export const ReadingProgress = dynamic(() => import("@/components/reading-progress").then(module => module.ReadingProgress));
export const ShareButtons = dynamic(() => import("@/components/share-buttons").then(module => module.ShareButtons));
