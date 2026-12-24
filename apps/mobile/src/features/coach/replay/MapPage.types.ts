import type { Ref } from "react";
import type { FromPage, ToPage } from "./messages";
export interface MapPageHandle {
  send(message: ToPage): void;
}
export interface MapPageProps {
  ref?: Ref<MapPageHandle>;
  onMessage: (message: FromPage) => void;
  label: string;
}
