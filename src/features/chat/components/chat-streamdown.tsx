import { createContext, useCallback, useContext, useId } from "react";
import type { ReactNode } from "react";
import { Block, Streamdown, parseMarkdownIntoBlocks } from "streamdown";
import type { BlockProps, StreamdownProps } from "streamdown";

import { chatMarkdownPlugins } from "../lib/chat-markdown-plugins.js";

const SurfaceSlot = createContext<{ marker: string; surface: ReactNode } | null>(null);

function ReplyBlock(props: BlockProps) {
  const slot = useContext(SurfaceSlot);
  return slot && props.content === slot.marker ? <>{slot.surface}</> : <Block {...props} />;
}

export function ChatStreamdown({
  children = "",
  surface,
  isAnimating,
  ...props
}: StreamdownProps & { surface?: ReactNode }) {
  const id = useId();
  const hasSurface = surface != null;
  // The marker is inserted after parsing, never read from the model as a command.
  let marker = `\0mindoc-surface:${id}\0`;
  while (children.includes(marker)) marker += "\0";
  const parseBlocks = useCallback(
    (text: string) => {
      const blocks = parseMarkdownIntoBlocks(text);
      return hasSurface ? [...blocks.filter((block) => block.trim()), marker] : blocks;
    },
    [hasSurface, marker],
  );
  return (
    <SurfaceSlot.Provider value={hasSurface ? { marker, surface } : null}>
      <Streamdown
        {...props}
        plugins={chatMarkdownPlugins}
        mode={isAnimating || hasSurface ? "streaming" : "static"}
        isAnimating={isAnimating}
        parseIncompleteMarkdown={isAnimating === true}
        BlockComponent={ReplyBlock}
        parseMarkdownIntoBlocksFn={parseBlocks}
      >
        {children}
      </Streamdown>
    </SurfaceSlot.Provider>
  );
}
