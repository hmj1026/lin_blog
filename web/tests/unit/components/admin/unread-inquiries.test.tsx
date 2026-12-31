import { render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SyncUnreadInquiries, UnreadInquiriesProvider } from "@/components/admin/unread-inquiries";

const refresh = vi.fn();
const router = { refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => refresh.mockReset());

const view = (shown: number | null, latest: number) => (
  <UnreadInquiriesProvider count={shown}><SyncUnreadInquiries count={latest} /></UnreadInquiriesProvider>
);

it("清單與選單筆數相同時不重新整理", () => {
  render(view(2, 2));
  expect(refresh).not.toHaveBeenCalled();
});

it("清單較新時重新整理一次，選單更新後不再重複", () => {
  const { rerender } = render(view(2, 3));
  expect(refresh).toHaveBeenCalledTimes(1);
  rerender(view(3, 3));
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("選單的筆數一直讀不到時，只嘗試一次", () => {
  const { rerender } = render(view(null, 3));
  rerender(view(null, 3));
  expect(refresh).toHaveBeenCalledTimes(1);
});
