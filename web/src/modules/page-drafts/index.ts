import { homepageDraftSchema, parsePublishableHomepage, type Homepage } from "@/modules/site-appearance/draft";
import {
  parseCollaborationDraft, parsePublishableCollaboration, parsePublishableServices, parseServicesDraft,
} from "@/modules/site-pages/draft";
import { parseAboutDraft, parsePublishableAbout } from "@/modules/site-settings/draft";
import { createPageDraftUseCases } from "./application/use-cases";
import { pageDraftRepositoryPrisma } from "./infrastructure/prisma/page-draft.repository.prisma";

export type { DraftRecord } from "./application/ports";
export * from "./client";

export const pageDraftUseCases = createPageDraftUseCases({
  repo: pageDraftRepositoryPrisma,
  rules: {
    homepage: {
      parseDraft: (payload) => homepageDraftSchema.parse(payload),
      parsePublish: (content) => parsePublishableHomepage(content as Homepage),
    },
    about: { parseDraft: parseAboutDraft, parsePublish: parsePublishableAbout },
    collaboration: { parseDraft: parseCollaborationDraft, parsePublish: parsePublishableCollaboration },
    services: { parseDraft: parseServicesDraft, parsePublish: parsePublishableServices },
  },
});
