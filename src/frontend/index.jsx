import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, DynamicTable, Heading, Inline, Link, Lozenge, SectionMessage, Spinner, Stack, Text, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const APPEARANCE = { critical: 'removed', high: 'moved', watch: 'inprogress', ok: 'success' };
const card = xcss({ padding: 'space.200', borderRadius: 'border.radius', backgroundColor: 'elevation.surface.sunken' });

const STALE_OPTIONS = [3, 5, 7, 14].map((d) => ({ label: `${d}d`, value: d }));

function Stat({ label, value, appearance }) {
  return (
    <Box xcss={card}>
      <Stack space="space.050">
        <Lozenge appearance={appearance} isBold>{label}</Lozenge>
        <Heading as="h2">{String(value)}</Heading>
      </Stack>
    </Box>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [staleDays, setStaleDays] = useState(5);

  const load = async (days) => {
    setLoading(true);
    setData(await invoke('getRadar', { staleDays: days }));
    setLoading(false);
  };

  useEffect(() => { load(staleDays); }, [staleDays]);

  if (loading && !data) return <Spinner label="Scanning project" />;
  if (data?.error) return <SectionMessage appearance="error"><Text>{data.error}</Text></SectionMessage>;

  const riskRows = data.risks.slice(0, 30).map((r) => ({
    key: r.key,
    cells: [
      { key: 'score', content: <Lozenge appearance={APPEARANCE[r.level]} isBold>{`${r.score} ${r.level}`}</Lozenge> },
      { key: 'issue', content: <Link href={`/browse/${r.key}`}>{r.key}</Link> },
      { key: 'summary', content: <Text>{r.summary}</Text> },
      { key: 'who', content: <Text>{r.assignee}</Text> },
      { key: 'why', content: <Text>{r.reasons.map((x) => x.text).join(' · ')}</Text> },
    ],
  }));

  const rootRows = data.rootBlockers.slice(0, 10).map((r) => ({
    key: r.key,
    cells: [
      { key: 'issue', content: <Link href={`/browse/${r.key}`}>{r.key}</Link> },
      { key: 'summary', content: <Text>{r.summary}</Text> },
      { key: 'down', content: <Text>{`${r.totalDownstream} issue(s)`}</Text> },
      { key: 'who', content: <Text>{r.assignee}</Text> },
      { key: 'self', content: r.isItselfBlocked ? <Lozenge appearance="moved">also blocked</Lozenge> : <Lozenge>root</Lozenge> },
    ],
  }));

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading as="h3">{data.headline}</Heading>
          <Text>{`Scanned ${data.scanned} open issue(s) in ${data.projectKey}. Scores add up concrete signals, shown in the Why column.`}</Text>
        </Stack>
        <Inline space="space.050" alignBlock="center">
          <Text>Stale after</Text>
          {STALE_OPTIONS.map((o) => (
            <Button key={o.value} appearance={o.value === staleDays ? 'primary' : 'subtle'} onClick={() => setStaleDays(o.value)}>
              {o.label}
            </Button>
          ))}
          <Button onClick={() => load(staleDays)} isDisabled={loading}>{loading ? 'Scanning' : 'Rescan'}</Button>
        </Inline>
      </Inline>

      <Inline space="space.200">
        <Stat label="Critical" value={data.counts.critical} appearance="removed" />
        <Stat label="High" value={data.counts.high} appearance="moved" />
        <Stat label="Watch" value={data.counts.watch} appearance="inprogress" />
        <Stat label="Root blockers" value={data.rootBlockers.length} appearance="default" />
      </Inline>

      <Heading as="h3">Fix these first: root blockers</Heading>
      {rootRows.length ? (
        <DynamicTable
          head={{ cells: [{ key: 'i', content: 'Issue' }, { key: 's', content: 'Summary' }, { key: 'd', content: 'Holds up' }, { key: 'a', content: 'Assignee' }, { key: 'x', content: '' }] }}
          rows={rootRows}
        />
      ) : (
        <SectionMessage appearance="success"><Text>No open blocker chains.</Text></SectionMessage>
      )}

      <Heading as="h3">Ranked risk</Heading>
      {riskRows.length ? (
        <DynamicTable
          head={{ cells: [{ key: 'sc', content: 'Score' }, { key: 'i', content: 'Issue' }, { key: 's', content: 'Summary' }, { key: 'a', content: 'Assignee' }, { key: 'w', content: 'Why' }] }}
          rows={riskRows}
          rowsPerPage={10}
        />
      ) : (
        <SectionMessage appearance="success"><Text>Nothing risky right now.</Text></SectionMessage>
      )}
      <Text>Ask the Blocker Radar agent in Rovo chat: "What is stuck in this project and who should I nudge?"</Text>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
