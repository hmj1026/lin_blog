"use client";

import dynamic from "next/dynamic";

export const ContentImage = dynamic(() => import("@/components/content-image").then(module => module.ContentImage));
