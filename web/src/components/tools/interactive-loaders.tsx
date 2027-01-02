"use client";

import dynamic from "next/dynamic";

// 各自分開載入：只有用到的工具才下載對應的程式
export const Calculator = dynamic(() => import("./calculator").then((module) => module.Calculator));
export const Checklist = dynamic(() => import("./checklist").then((module) => module.Checklist));
export const PromptLibrary = dynamic(() => import("./prompt-library").then((module) => module.PromptLibrary));
