"use client";
import { createContext, useContext } from "react";

/** What the signed-in person may do, for feed components that need it (for example the opportunity sheet). */
const ViewerContext = createContext<{ isAdmin: boolean }>({ isAdmin: false });

export function ViewerProvider({ isAdmin, children }: { isAdmin: boolean; children: React.ReactNode }) {
  return <ViewerContext.Provider value={{ isAdmin }}>{children}</ViewerContext.Provider>;
}

export const useViewer = () => useContext(ViewerContext);
