"use client";

import dynamic from "next/dynamic";

export const ToolBodyLoader = dynamic(() => import("./tool-body").then((module) => module.ToolBody));
