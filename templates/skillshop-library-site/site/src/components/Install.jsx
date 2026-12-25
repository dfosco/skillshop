import React, { useEffect, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Tabs } from '@base-ui/react/tabs';

export default function Install({ command, name }) {
  const [format, setFormat] = useState('Agent');
  const [feedback, setFeedback] = useState(null);
  const instructions = {
    Agent: `Install the ${name} skill in this project. If Skillshop is missing, install it from npm following the README at https://github.com/dfosco/skillshop. Then run \`${command}\` and verify the installation.`,
    CLI: command,
  };
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);

  async function copy(mode) {
    try {
      await navigator.clipboard.writeText(instructions[mode]);
      setFeedback({ mode, message: 'Copied' });
    } catch {
      setFeedback({ mode, message: 'Select and copy the text manually' });
    }
  }

  return <Tabs.Root value={format} onValueChange={value => { setFormat(value); setFeedback(null); }}
    className="overflow-hidden rounded-xl border border-line bg-panel">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
      <h2 className="font-semibold text-base">Install skill</h2>
      <Tabs.List aria-label="Installation method" className="grid grid-cols-2 rounded-lg border border-line bg-paper p-1 text-sm font-medium">
        {Object.keys(instructions).map(mode => <Tabs.Tab key={mode} value={mode}
          className="cursor-pointer rounded-md px-3 py-1.5 text-muted hover:text-ink data-[active]:bg-ink data-[active]:text-panel focus-visible:outline-2 focus-visible:outline-accent">
          {mode}
        </Tabs.Tab>)}
      </Tabs.List>
    </div>
    {Object.entries(instructions).map(([mode, text]) => <Tabs.Panel key={mode} value={mode}>
      <div className="flex items-start gap-3 p-4">
        <code className="min-w-0 flex-1 select-text text-sm font-mono leading-relaxed [overflow-wrap:anywhere]">{text}</code>
        <Button onClick={() => copy(mode)} aria-label={mode === 'Agent' ? 'Copy agent instructions' : 'Copy CLI command'}
          className="cursor-pointer shrink-0 border border-line rounded-lg px-3 py-2 text-sm hover:bg-tint">
          {feedback?.mode === mode && feedback.message === 'Copied' ? 'Copied!' : 'Copy'}
        </Button>
      </div>
    </Tabs.Panel>)}
    <span role="status" className="block text-xs text-muted empty:hidden px-4 pb-3">{feedback?.mode === format && feedback.message}</span>
  </Tabs.Root>;
}
