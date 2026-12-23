// A move in a few words, with places the way the board shows them: a corner
// as the number tokens around it, each on the colour of its terrain. In plain
// text (why.ts) the same corner is "6·8·5".

import { RESOURCE_COLORS } from '@platform/utils/hexLayout';
import type { ActionJson } from '../grades';
import { actionText, cornerText, type Names } from '../why';

function Corner({ node, names }: { node: number; names: Names }) {
  const hexes = (names.topo.nodes[node]?.hexes ?? []).map((h) => names.board.hexes[h]).filter((h) => h && h.number > 0);
  if (hexes.length === 0) return <>the coast</>;
  return (
    <span className="corner" role="img" aria-label={cornerText(names, node)} title={hexes.map((h) => `${h.number} ${h.terrain}`).join(', ')}>
      {hexes.map((h, i) => (
        <span key={i} style={{ background: RESOURCE_COLORS[h.terrain] }}>
          {h.number}
        </span>
      ))}
    </span>
  );
}

/** `than`: the move it stands next to, so two roads are "a road" and "another road". */
export function Move({ a, names, than }: { a: ActionJson; names: Names; than?: ActionJson }) {
  if ((a.kind === 'build_settlement' || a.kind === 'upgrade_city') && a.target !== undefined) {
    return (
      <>
        a {a.kind === 'upgrade_city' ? 'city' : 'settlement'} on <Corner node={a.target} names={names} />
      </>
    );
  }
  return <>{actionText(a, names, than)}</>;
}
