import type { Notice } from "@grouperer/protocol";
import type { ToastTone } from "../ui/toastStore.js";

export interface NoticePresentation {
  readonly tone: ToastTone;
  readonly message: string;
  readonly clearRoom: boolean;
}

export function noticePresentation(notice: Notice): NoticePresentation {
  if (notice.code === "kicked") {
    return {
      tone: "error",
      message: notice.message.length > 0 ? notice.message : "You were removed from the room.",
      clearRoom: true,
    };
  }
  if (notice.code === "abandoned") {
    return {
      tone: "info",
      message: "Run abandoned. Back to the lobby.",
      clearRoom: false,
    };
  }
  return {
    tone: "info",
    message: notice.message.length > 0 ? notice.message : notice.code,
    clearRoom: false,
  };
}
