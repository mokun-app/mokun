/**
 * Button row of a dialog footer. Callers list the buttons in the Mac order
 * (cancel first, confirm last); Windows puts the affirmative button first, so
 * a row made only of `Button`s is mirrored there. A row with any other child
 * (a spacer, a hint) keeps its authored layout.
 */

import { Children, Fragment, isValidElement, type JSX, type ReactNode } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { useUiPlatform } from "../ui-platform.js";
import { Button } from "./Button.js";

function flatten(node: ReactNode): ReactNode[] {
  return Children.toArray(node).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? flatten(child.props.children)
      : [child]
  );
}

export function orderDialogActions(node: ReactNode, platform: DesktopPlatform): ReactNode[] {
  const children = flatten(node);
  const allButtons = children.every((child) => isValidElement(child) && child.type === Button);
  return platform === "windows" && allButtons ? children.reverse() : children;
}

export function DialogActions({ children }: { children: ReactNode }): JSX.Element {
  return <>{orderDialogActions(children, useUiPlatform())}</>;
}
