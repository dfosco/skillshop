import React, { useEffect, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Tabs } from '@base-ui/react/tabs';

export default function Install({ command, name }) {
  const [format, setFormat] = useState('command');
  const [status, setStatus] = useState('');
  const value = format === 'command' ? command : `Install the ${name} skill using this command: ${command}`;
  useEffect(() => { if (status) { const timer = setTimeout(() => setStatus(''), 2500); return () => clearTimeout(timer); } }, [status]);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setStatus('Copied'); }
    catch { setStatus('Select and copy the text manually'); }
  }
  return <Tabs.Root value={format} onValueChange={v => { setFormat(v); setStatus(''); }}>
    <div className="flex items-center justify-between gap-4 mb-3">
      <h2 className="font-semibold text-base">Install skill</h2>
      <Tabs.List className="flex gap-1 border border-line rounded-lg bg-paper p-1 text-xs">
        <Tabs.Tab value="command" className="px-3 py-1.5 rounded-md data-[active]:bg-panel data-[active]:text-ink text-muted">Command</Tabs.Tab>
        <Tabs.Tab value="prompt" className="px-3 py-1.5 rounded-md data-[active]:bg-panel data-[active]:text-ink text-muted">Prompt</Tabs.Tab>
      </Tabs.List>
    </div>
    {['command','prompt'].map(item => <Tabs.Panel key={item} value={item}>
      <div className="flex items-start gap-3 rounded-xl border border-line bg-panel p-4">
        <code className="text-sm font-mono min-w-0 flex-1 break-all leading-loose">{value}</code>
        <Button onClick={copy} className="text-sm shrink-0 border border-line rounded-lg px-3 py-2 hover:bg-tint">{status === 'Copied' ? 'Copied!' : 'Copy'}</Button>
      </div>
    </Tabs.Panel>)}
    <span role="status" className="text-xs text-muted mt-2 block">{status}</span>
  </Tabs.Root>;
}
