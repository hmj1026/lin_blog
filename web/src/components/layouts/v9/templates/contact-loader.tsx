"use client";

import dynamic from "next/dynamic";

export const ContactForm = dynamic(() => import("@/components/contact/contact-form").then(module => module.ContactForm));
