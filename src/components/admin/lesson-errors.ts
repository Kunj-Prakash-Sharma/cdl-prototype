import type { CatalogErrorCode } from "@/modules/catalog/types";

/** Plain-words text for each error code the lesson actions can return (the codes are the contract; the wording lives here). */
export const ERROR_TEXT: Partial<Record<CatalogErrorCode, string>> = {
  invalid_input: "Check the value and try again.",
  not_found: "This lesson no longer exists. Refresh the page.",
  no_video: "Upload a video first, then publish.",
  incomplete: "Add a description and at least one skill first.",
  unavailable: "Something went wrong on our side. Try again in a moment.",
};
