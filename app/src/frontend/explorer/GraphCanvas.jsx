import React from 'react';
import ReactFlow, { Background, Controls, MiniMap, ReactFlowProvider, useReactFlow } from 'reactflow';

// Lazily loaded by App.jsx (React.lazy) so the overview/panel initial bundle
// does not download or parse React Flow — the graph chunk loads only when a
// graph is actually shown. Keep these token values in sync with palette in
// App.jsx (Atlassian design tokens).
const border = '#DFE1E6';
const canvas = '#FFFFFF';
const brand = '#1868DB';
const text = '#172B4D';

const fitButtonStyle = {
  padding: '6px 12px',
  borderRadius: 6,
  border: `1px solid ${border}`,
  background: canvas,
  color: text,
  fontWeight: 600,
  cursor: 'pointer',
};

function GraphInner({ nodes, edges, onNodeClick, showFit }) {
  const flow = useReactFlow();
  return (
    <>
      {showFit ? (
        <div style={{ position: 'absolute', top: 8, right: 8, zIndex: 5 }}>
          <button style={fitButtonStyle} onClick={() => flow.fitView({ padding: 0.2 })}>
            Fit to view
          </button>
        </div>
      ) : null}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        fitViewOptions={{ padding: 0.2, minZoom: 0.2, maxZoom: 1.2 }}
        minZoom={0.2}
        maxZoom={1.6}
        nodesDraggable
        nodesConnectable={false}
        onNodeClick={(event, node) => onNodeClick && onNodeClick(node)}
      >
        <Background />
        <Controls />
        <MiniMap pannable zoomable />
      </ReactFlow>
    </>
  );
}

export default function GraphCanvas({ nodes, edges, height, onNodeClick, showFit = true }) {
  return (
    <div style={{ position: 'relative', height, width: '100%', minHeight: 0, border: `1px solid ${border}`, borderRadius: 8, background: canvas, overflow: 'hidden' }}>
      <ReactFlowProvider>
        <GraphInner nodes={nodes} edges={edges} onNodeClick={onNodeClick} showFit={showFit} />
      </ReactFlowProvider>
    </div>
  );
}
