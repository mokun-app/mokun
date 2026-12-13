import type { BaseCatalog } from "./catalogs/index.js";

/** `{{device}}` is filled from the platform (`setUiDevice`), so a call need not pass it. */
type WithoutDevice<S extends string> = S extends `${infer A}{{device}}${infer B}`
  ? WithoutDevice<`${A}${B}`>
  : S;
type PlatformFilled<T> = {
  [K in keyof T]: T[K] extends string ? WithoutDevice<T[K]> : PlatformFilled<T[K]>;
};

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: { translation: PlatformFilled<BaseCatalog> };
    returnNull: false;
  }
}
