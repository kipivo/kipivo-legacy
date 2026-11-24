import type { EmailContent } from "@kipivo/email/templates";
import { Button } from "@kipivo/ui/components/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kipivo/ui/components/tabs";
import { useState } from "react";

interface EmailPreviewProps {
  from: string;
  to: string;
  email: EmailContent;
}

export function EmailPreview({ from, to, email }: EmailPreviewProps) {
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl border border-border bg-card p-4 text-sm">
        <dt className="font-medium text-muted-foreground">From</dt>
        <dd className="min-w-0 break-all text-foreground">{from}</dd>
        <dt className="font-medium text-muted-foreground">To</dt>
        <dd className="min-w-0 break-all text-foreground">{to}</dd>
        <dt className="font-medium text-muted-foreground">Subject</dt>
        <dd className="min-w-0 font-medium text-foreground">{email.subject}</dd>
      </dl>

      <Tabs defaultValue="html" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList aria-label="Email format" variant="line">
            <TabsTrigger value="html">HTML</TabsTrigger>
            <TabsTrigger value="text">Plain text</TabsTrigger>
          </TabsList>
          <div className="flex items-center gap-1.5" role="group" aria-label="Preview width">
            <Button
              type="button"
              size="sm"
              variant={viewport === "desktop" ? "default" : "outline"}
              aria-pressed={viewport === "desktop"}
              onClick={() => setViewport("desktop")}
            >
              Desktop
            </Button>
            <Button
              type="button"
              size="sm"
              variant={viewport === "mobile" ? "default" : "outline"}
              aria-pressed={viewport === "mobile"}
              onClick={() => setViewport("mobile")}
            >
              Mobile
            </Button>
          </div>
        </div>

        <TabsContent value="html">
          <div className="flex justify-center rounded-xl border border-border bg-muted/40 p-4">
            <iframe
              title={`${email.subject} email preview`}
              srcDoc={email.html}
              sandbox=""
              className={
                viewport === "desktop"
                  ? "h-[520px] w-full max-w-[640px] rounded-lg border border-border bg-[#FAF9F5]"
                  : "h-[560px] w-[375px] max-w-full rounded-lg border border-border bg-[#FAF9F5]"
              }
            />
          </div>
        </TabsContent>

        <TabsContent value="text">
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-border bg-card p-4 font-mono text-xs leading-relaxed text-foreground">
            {email.text}
          </pre>
        </TabsContent>
      </Tabs>
    </div>
  );
}
