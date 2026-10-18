import * as fs from 'fs-extra';
import * as cheerio from 'cheerio';
import * as path from 'path';

const normalizeName = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

const toDiagramTargetId = (name: string): string => {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `diagram-${slug || 'root'}`;
};

export interface Diagram {
  name: string;
  $: any;
  rootGroup: any;
  viewBox: { x: number; y: number; width: number; height: number };
  contentBounds: { x: number; y: number; width: number; height: number };
}

function getShapeBounds(shape: any) {
  const tagName = shape.prop('tagName')?.toLowerCase();
  if (tagName === 'rect') {
    return {
      x: parseFloat(shape.attr('x') || '0'),
      y: parseFloat(shape.attr('y') || '0'),
      width: parseFloat(shape.attr('width') || '0'),
      height: parseFloat(shape.attr('height') || '0')
    };
  }

  if (tagName === 'circle') {
    const r = parseFloat(shape.attr('r') || '0');
    const cx = parseFloat(shape.attr('cx') || '0');
    const cy = parseFloat(shape.attr('cy') || '0');
    return { x: cx - r, y: cy - r, width: r * 2, height: r * 2 };
  }

  if (tagName === 'ellipse') {
    const rx = parseFloat(shape.attr('rx') || '0');
    const ry = parseFloat(shape.attr('ry') || '0');
    const cx = parseFloat(shape.attr('cx') || '0');
    const cy = parseFloat(shape.attr('cy') || '0');
    return { x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 };
  }

  if (tagName === 'polygon') {
    const points = shape.attr('points');
    if (!points) return null;
    const coords = points.split(/[\s,]+/).map(Number).filter((n: number) => !isNaN(n));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let index = 0; index < coords.length; index += 2) {
      minX = Math.min(minX, coords[index]);
      maxX = Math.max(maxX, coords[index]);
      minY = Math.min(minY, coords[index + 1]);
      maxY = Math.max(maxY, coords[index + 1]);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      return null;
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  return null;
}

function estimateContentBounds($: any, svgEl: any, fallback: { x: number; y: number; width: number; height: number }) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includeRect = (x: number, y: number, w: number, h: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) return;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };

  svgEl.find('rect').each((_: any, el: any) => {
    const rect = $(el);
    includeRect(
      parseFloat(rect.attr('x') || '0'),
      parseFloat(rect.attr('y') || '0'),
      parseFloat(rect.attr('width') || '0'),
      parseFloat(rect.attr('height') || '0')
    );
  });

  svgEl.find('circle').each((_: any, el: any) => {
    const circle = $(el);
    const cx = parseFloat(circle.attr('cx') || '0');
    const cy = parseFloat(circle.attr('cy') || '0');
    const r = parseFloat(circle.attr('r') || '0');
    includeRect(cx - r, cy - r, r * 2, r * 2);
  });

  svgEl.find('ellipse').each((_: any, el: any) => {
    const ellipse = $(el);
    const cx = parseFloat(ellipse.attr('cx') || '0');
    const cy = parseFloat(ellipse.attr('cy') || '0');
    const rx = parseFloat(ellipse.attr('rx') || '0');
    const ry = parseFloat(ellipse.attr('ry') || '0');
    includeRect(cx - rx, cy - ry, rx * 2, ry * 2);
  });

  if (minX === Infinity || minY === Infinity || maxX === -Infinity || maxY === -Infinity) {
    return fallback;
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY
  };
}

function extractPathCoordinates(d: string): Array<{ x: number; y: number }> {
  const values = d.match(/-?\d*\.?\d+/g)?.map(Number) ?? [];
  const coordinates: Array<{ x: number; y: number }> = [];

  for (let index = 0; index + 1 < values.length; index += 2) {
    const x = values[index];
    const y = values[index + 1];
    if (Number.isFinite(x) && Number.isFinite(y)) {
      coordinates.push({ x, y });
    }
  }

  return coordinates;
}

function isConnectorWithinBounds(
  element: any,
  bounds: { x: number; y: number; width: number; height: number },
  padding = 12
): boolean {
  const tagName = element.prop('tagName')?.toLowerCase();
  const minX = bounds.x - padding;
  const minY = bounds.y - padding;
  const maxX = bounds.x + bounds.width + padding;
  const maxY = bounds.y + bounds.height + padding;

  let coordinates: Array<{ x: number; y: number }> = [];

  if (tagName === 'line') {
    coordinates = [
      { x: parseFloat(element.attr('x1') || '0'), y: parseFloat(element.attr('y1') || '0') },
      { x: parseFloat(element.attr('x2') || '0'), y: parseFloat(element.attr('y2') || '0') }
    ];
  } else if (tagName === 'path') {
    coordinates = extractPathCoordinates(element.attr('d') || '');
  }

  if (coordinates.length === 0) {
    return false;
  }

  return coordinates.every(({ x, y }) => x >= minX && x <= maxX && y >= minY && y <= maxY);
}

export async function parseDiagrams(svgPaths: string[]): Promise<Map<string, Diagram>> {
  const diagrams = new Map<string, Diagram>();

  for (const svgPath of svgPaths) {
    const name = path.basename(svgPath, '.svg');
    const content = await fs.readFile(svgPath, 'utf-8');
    const $ = cheerio.load(content, { xmlMode: true });
    
    const svgEl = $('svg').first();
    const viewBoxAttr = svgEl.attr('viewBox');
    let viewBox = { x: 0, y: 0, width: 1000, height: 1000 };
    
    if (viewBoxAttr) {
      const parts = viewBoxAttr.split(' ').map(Number);
      if (parts.length === 4) {
        viewBox = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
      }
    } else {
      const width = parseFloat(svgEl.attr('width') || '1000');
      const height = parseFloat(svgEl.attr('height') || '1000');
      viewBox = { x: 0, y: 0, width, height };
    }

    // Keep the original <svg> element to preserve viewBox semantics
    svgEl.attr('id', toDiagramTargetId(name));
    svgEl.addClass('diagram-group');
    svgEl.attr('width', viewBox.width.toString());
    svgEl.attr('height', viewBox.height.toString());
    svgEl.removeAttr('style'); // Remove max-width style that mermaid adds

    const contentBounds = estimateContentBounds($, svgEl, viewBox);
    diagrams.set(name, { name, $, rootGroup: svgEl, viewBox, contentBounds });
  }

  return diagrams;
}

export function compileFractalSvg(diagrams: Map<string, Diagram>, rootName: string): { svg: string, css: string } {
  const rootDiagram = diagrams.get(rootName);
  if (!rootDiagram) {
    throw new Error(`Root diagram "${rootName}" not found.`);
  }

  const diagramTargetIds = new Map<string, string>();
  for (const diagramName of diagrams.keys()) {
    diagramTargetIds.set(diagramName, toDiagramTargetId(diagramName));
  }

  const resolveChildDiagramName = (nodeText: string, currentDiagramName: string): string | null => {
    if (diagrams.has(nodeText) && nodeText !== currentDiagramName) {
      return nodeText;
    }

    const normalizedNodeText = normalizeName(nodeText);
    for (const candidateName of diagrams.keys()) {
      if (candidateName === currentDiagramName) continue;
      if (normalizeName(candidateName) === normalizedNodeText) {
        return candidateName;
      }
    }

    return null;
  };

  const getNodeLabelCandidates = (node: any, $: any): string[] => {
    const candidates = (node
      .find('text tspan, text, foreignObject')
      .map((_: any, el: any) => $(el).text().trim())
      .get()
      .map((value: string) => value.replace(/\s+/g, ' ').trim())
      .filter((value: string) => value.length > 0)
      .filter((value: string) => !/^<<.*>>$/.test(value))) as string[];

    return Array.from(new Set(candidates));
  };

  const getDiagramNodes = (diagram: Diagram) => {
    const flowchartNodes = diagram.rootGroup.find('.node');
    if (flowchartNodes.length > 0) {
      return flowchartNodes;
    }

    return diagram.rootGroup.find('g').filter((_: any, el: any) => {
      const candidate = diagram.$(el);
      const text = candidate.find('text, foreignObject').text().trim();
      if (!text) return false;
      return candidate.find('rect, circle, polygon, ellipse').length > 0;
    });
  };

  const diagramHasLinkableChildren = (diagramName: string): boolean => {
    const diagram = diagrams.get(diagramName);
    if (!diagram) return false;

    const nodes = getDiagramNodes(diagram);
    let found = false;
    nodes.each((_: any, nodeEl: any) => {
      const node = diagram.$(nodeEl);
      const labelCandidates = getNodeLabelCandidates(node, diagram.$);
      for (const candidate of labelCandidates) {
        const childDiagramName = resolveChildDiagramName(candidate, diagramName);
        if (childDiagramName) {
          found = true;
          return false;
        }
      }
      return undefined;
    });

    return found;
  };

  const diagramFocusBounds = new Map<string, { bounds: { x: number; y: number; width: number; height: number }; matchedName: boolean }>();

  const getFocusBounds = (diagram: Diagram): { bounds: { x: number; y: number; width: number; height: number }; matchedName: boolean } => {
    const cached = diagramFocusBounds.get(diagram.name);
    if (cached) {
      return cached;
    }

    let focusBounds = diagram.contentBounds;
    let largestBounds = diagram.contentBounds;
    let largestArea = -1;
    let foundNameMatch = false;
    const candidates = diagram.rootGroup.find('g');
    candidates.each((_: any, element: any) => {
      const node = diagram.$(element);
      const shape = node.find('.label-container, .basic, rect, circle, polygon, ellipse').first();
      if (!shape || shape.length === 0) {
        return;
      }

      const bounds = getShapeBounds(shape);
      if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
        return;
      }

      const area = bounds.width * bounds.height;
      if (area > largestArea) {
        largestArea = area;
        largestBounds = bounds;
      }

      const labels = getNodeLabelCandidates(node, diagram.$);
      const matchesDiagramName = labels.some((label) => normalizeName(label) === normalizeName(diagram.name));
      if (!matchesDiagramName) {
        return;
      }
      foundNameMatch = true;
      focusBounds = bounds;
      return false;
    });

    if (!foundNameMatch && largestArea > 0) {
      focusBounds = largestBounds;
    }

    const result = { bounds: focusBounds, matchedName: foundNameMatch };
    diagramFocusBounds.set(diagram.name, result);
    return result;
  };

  const cssRules: string[] = [];
  const processed = new Set<string>();
  const parentToChild = new Map<string, string>();

  const findFallbackChildDiagramName = (currentDiagramName: string): string | null => {
    const alreadyUsedChildren = new Set(parentToChild.values());
    const candidates: Diagram[] = [];

    for (const [candidateName, candidateDiagram] of diagrams.entries()) {
      if (candidateName === currentDiagramName) continue;
      if (processed.has(candidateName)) continue;
      if (alreadyUsedChildren.has(candidateName)) continue;
      candidates.push(candidateDiagram);
    }

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => (b.contentBounds.width * b.contentBounds.height) - (a.contentBounds.width * a.contentBounds.height));
    return candidates[0].name;
  };

  function processDiagram(diagramName: string, parentTransform: { x: number, y: number, scale: number }) {
    if (processed.has(diagramName)) return;
    processed.add(diagramName);

    const diagram = diagrams.get(diagramName);
    if (!diagram) return;

    // Find all nodes in this diagram
    // Mermaid flowcharts use .node, sequence diagrams use .actor, etc.
    // We'll look for .node for now as a primary target
    const nodes = getDiagramNodes(diagram);

    const getNodeArea = (node: any): number => {
      const shape = node.find('.label-container, .basic, rect, circle, polygon, ellipse').first();
      if (!shape || shape.length === 0) return 0;
      const tagName = shape.prop('tagName')?.toLowerCase();
      if (tagName === 'rect') {
        return parseFloat(shape.attr('width') || '0') * parseFloat(shape.attr('height') || '0');
      }
      if (tagName === 'circle') {
        const r = parseFloat(shape.attr('r') || '0');
        return Math.PI * r * r;
      }
      if (tagName === 'ellipse') {
        const rx = parseFloat(shape.attr('rx') || '0');
        const ry = parseFloat(shape.attr('ry') || '0');
        return Math.PI * rx * ry;
      }
      return 0;
    };

    let fallbackNodeEl: any = null;
    let largestArea = -1;
    nodes.each((_: any, candidateEl: any) => {
      const candidateNode = diagram.$(candidateEl);
      const area = getNodeArea(candidateNode);
      if (area > largestArea) {
        largestArea = area;
        fallbackNodeEl = candidateEl;
      }
    });

    nodes.each((_: any, nodeEl: any) => {
      const node = diagram.$(nodeEl);
      // Extract text content
      const labelCandidates = getNodeLabelCandidates(node, diagram.$);
      let childDiagramName: string | null = null;
      for (const candidate of labelCandidates) {
        childDiagramName = resolveChildDiagramName(candidate, diagramName);
        if (childDiagramName) break;
      }
      if (!childDiagramName && !parentToChild.has(diagramName) && nodeEl === fallbackNodeEl) {
        childDiagramName = findFallbackChildDiagramName(diagramName);
      }
      if (childDiagramName) {
        parentToChild.set(diagramName, childDiagramName);
        // We found a match! This node should link to the child diagram
        const childDiagram = diagrams.get(childDiagramName)!;
        
        // Wrap node in an anchor
        const childTargetId = diagramTargetIds.get(childDiagramName)!;
        const anchor = diagram.$(`<a href="#${childTargetId}"></a>`);
        node.wrap(anchor);

        // Try to find the bounding box of the node
        // Mermaid usually has a .label-container or .basic class for the main shape
        const shape = node.find('.label-container, .basic, rect, circle, polygon').first();
        let nodeWidth = 100;
        let nodeHeight = 50;
        let nodeX = -50;
        let nodeY = -25;

        if (shape.length > 0) {
          const tagName = shape.prop('tagName')?.toLowerCase();
          if (tagName === 'rect') {
            nodeWidth = parseFloat(shape.attr('width') || '100');
            nodeHeight = parseFloat(shape.attr('height') || '50');
            nodeX = parseFloat(shape.attr('x') || '0');
            nodeY = parseFloat(shape.attr('y') || '0');
          } else if (tagName === 'circle') {
            const r = parseFloat(shape.attr('r') || '50');
            nodeWidth = r * 2;
            nodeHeight = r * 2;
            nodeX = parseFloat(shape.attr('cx') || '0') - r;
            nodeY = parseFloat(shape.attr('cy') || '0') - r;
          } else if (tagName === 'polygon') {
            const points = shape.attr('points');
            if (points) {
              const coords = points.split(/[\s,]+/).map(parseFloat).filter((n: number) => !isNaN(n));
              let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
              for (let i = 0; i < coords.length; i += 2) {
                minX = Math.min(minX, coords[i]);
                maxX = Math.max(maxX, coords[i]);
                minY = Math.min(minY, coords[i+1]);
                maxY = Math.max(maxY, coords[i+1]);
              }
              if (minX !== Infinity) {
                nodeWidth = maxX - minX;
                nodeHeight = maxY - minY;
                nodeX = minX;
                nodeY = minY;
              }
            }
          }
        }

        // Fallback for paths, g, or unknown shapes: use foreignObject dimensions
        if (nodeX === -50 && nodeY === -25) {
          const fo = node.find('foreignObject').first();
          if (fo.length > 0) {
            const w = parseFloat(fo.attr('width') || '0');
            const h = parseFloat(fo.attr('height') || '0');
            if (w > 0 && h > 0) {
              nodeWidth = w + 40;
              nodeHeight = h + 30;
              nodeX = -nodeWidth / 2;
              nodeY = -nodeHeight / 2;
            }
          }
        }

        // The node itself might have a transform="translate(x,y)"
        const transformAttr = node.attr('transform');
        let translateX = 0;
        let translateY = 0;
        if (transformAttr) {
          const match = transformAttr.match(/translate\(([^,]+)[,\s]+([^)]+)\)/);
          if (match) {
            translateX = parseFloat(match[1]);
            translateY = parseFloat(match[2]);
          }
        }

        // Calculate absolute position in the world
        const absX = parentTransform.x + (translateX + nodeX) * parentTransform.scale;
        const absY = parentTransform.y + (translateY + nodeY) * parentTransform.scale;
        
        // Calculate scale to fit child diagram into this node
        const scaleX = nodeWidth / childDiagram.viewBox.width;
        const scaleY = nodeHeight / childDiagram.viewBox.height;
        const childScale = Math.min(scaleX, scaleY) * 0.9; // 90% to leave some padding

        // Center the child diagram inside the node
        const childOffsetX = (nodeWidth - childDiagram.viewBox.width * childScale) / 2;
        const childOffsetY = (nodeHeight - childDiagram.viewBox.height * childScale) / 2;

        // Position the child layer in diagram coordinates so it can render above the parent diagram.
        const finalX = nodeX + childOffsetX;
        const finalY = nodeY + childOffsetY;
        const childHasChildren = diagramHasLinkableChildren(childDiagramName);
        const childFocus = getFocusBounds(childDiagram);
        const childFocusBounds = childHasChildren ? childFocus.bounds : childFocus.bounds;

        // Recursively process the child diagram before cloning it into this node
        processDiagram(childDiagramName, {
          x: absX + childOffsetX * parentTransform.scale,
          y: absY + childOffsetY * parentTransform.scale,
          scale: parentTransform.scale * childScale
        });

        // Inject child diagram contents into this node without nesting a full <svg> viewport.
        const wrapperTranslateX = translateX + finalX;
        const wrapperTranslateY = translateY + finalY;
        const childWrapperTransform = childHasChildren
          ? `translate(${wrapperTranslateX}, ${wrapperTranslateY}) scale(${childScale}) translate(${-childDiagram.viewBox.x}, ${-childDiagram.viewBox.y})`
          : `translate(${wrapperTranslateX}, ${wrapperTranslateY}) scale(${childScale})`;
        const childWrapper = diagram.$(
          `<g id="${childTargetId}" class="child-diagram" transform="${childWrapperTransform}"></g>`
        );

        childWrapper.append(
          diagram.$(
            `<rect class="child-diagram-backdrop" x="${childDiagram.viewBox.x - 10000}" y="${childDiagram.viewBox.y - 10000}" width="${childDiagram.viewBox.width + 20000}" height="${childDiagram.viewBox.height + 20000}" fill="#ffffff"></rect>`
          )
        );

        // Clone the child diagram contents so deeper levels keep their processed links and ids.
        childWrapper.append(childDiagram.rootGroup.contents().clone());
        diagram.rootGroup.append(childWrapper);

        // Calculate the camera transform needed to zoom into this child diagram
        // We want the child diagram to be centered on the screen
        // The screen center is at 50vw, 50vh.
        // We want the center of the child diagram to map to 50vw, 50vh.
        
        const viewportWidth = 1200;
        const viewportHeight = 800;
        const fitPadding = 0.85;
        const childFrameBounds = childHasChildren ? childDiagram.contentBounds : childFocusBounds;
        const childWorldWidth = childFrameBounds.width * parentTransform.scale * childScale;
        const childWorldHeight = childFrameBounds.height * parentTransform.scale * childScale;
        const rawCameraScale = Math.min(
          (viewportWidth * fitPadding) / childWorldWidth,
          (viewportHeight * fitPadding) / childWorldHeight
        );
        const minCameraScale = 0.2;
        const maxCameraScale = childHasChildren ? 20 : 10;
        const cameraScale = Math.max(minCameraScale, Math.min(rawCameraScale, maxCameraScale));
        
        // Center of the child diagram in world coordinates
        const childContentCenterX = childFocusBounds.x + childFocusBounds.width / 2;
        const childContentCenterY = childFocusBounds.y + childFocusBounds.height / 2;
        const childCenterX = absX + (childOffsetX + (childContentCenterX - (childHasChildren ? childDiagram.viewBox.x : 0)) * childScale) * parentTransform.scale;
        const focusBiasY = childHasChildren && childFocus.matchedName
          ? Math.max(0, childFocusBounds.y - childDiagram.contentBounds.y) * parentTransform.scale * childScale
          : 0;
        const childCenterY = absY + (childOffsetY + (childContentCenterY - (childHasChildren ? childDiagram.viewBox.y : 0)) * childScale) * parentTransform.scale + focusBiasY;

        // X = 50vw - childCenterX * cameraScale
        // Y = 50vh - childCenterY * cameraScale
        const camTranslateX = `- ${childCenterX * cameraScale}px`;
        const camTranslateY = `- ${childCenterY * cameraScale}px`;

        cssRules.push(`
          #master-svg:has(#${childTargetId}:target) #camera {
            transform: translate(calc(50vw ${camTranslateX}), calc(50vh ${camTranslateY})) scale(${cameraScale});
          }
        `);

      }
    });
  }

  // Start processing from the root
  processDiagram(rootName, { x: 0, y: 0, scale: 1 });

  // Center the root diagram initially
  const viewportWidth = 1200;
  const viewportHeight = 800;
  const fitPadding = 0.88;
  const rootScale = Math.min(
    1,
    Math.min(
      (viewportWidth * fitPadding) / rootDiagram.viewBox.width,
      (viewportHeight * fitPadding) / rootDiagram.viewBox.height
    )
  );
  const rootCenterX = rootDiagram.contentBounds.x + rootDiagram.contentBounds.width / 2;
  const rootCenterY = rootDiagram.contentBounds.y + rootDiagram.contentBounds.height / 2;
  const rootCamTranslateX = `- ${rootCenterX * rootScale}px`;
  const rootCamTranslateY = `- ${rootCenterY * rootScale}px`;

  const leafOverlayCssRules: string[] = [];
  const leafOverlays: Array<{
    overlayId: string;
    targetId: string;
    diagram: Diagram;
    focusBounds: { x: number; y: number; width: number; height: number };
    viewBox: { x: number; y: number; width: number; height: number };
    simplifyConnections: boolean;
  }> = [];

  for (const [diagramName, diagram] of diagrams.entries()) {
    if (diagramName === rootName) continue;

    const targetId = diagramTargetIds.get(diagramName)!;
    const overlayId = `overlay-${targetId}`;
    const focusBounds = getFocusBounds(diagram).bounds;
    const showFullDiagram = parentToChild.has(diagramName);
    const baseBounds = showFullDiagram ? diagram.contentBounds : focusBounds;
    const horizontalPadding = Math.max(baseBounds.width * 0.14, 96);
    const topPadding = Math.max(baseBounds.height * 0.04, 56);
    const bottomPadding = Math.max(baseBounds.height * 0.08, 120);
    const viewBox = {
      x: baseBounds.x - horizontalPadding,
      y: baseBounds.y - topPadding,
      width: baseBounds.width + horizontalPadding * 2,
      height: baseBounds.height + topPadding + bottomPadding
    };

    leafOverlayCssRules.push(`
      #master-svg:has(#${targetId}:target) #camera {
        opacity: 0;
        pointer-events: none;
      }
      #master-svg:has(#${targetId}:target) #${overlayId} {
        opacity: 1;
        pointer-events: all;
      }
    `);

    leafOverlays.push({
      overlayId,
      targetId,
      diagram,
      focusBounds,
      viewBox,
      simplifyConnections: !showFullDiagram
    });
  }

  // Generate the final SVG
  const finalSvg = cheerio.load('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="master-svg" width="100vw" height="100vh"></svg>', { xmlMode: true });
  
  // Add base CSS
  const style = finalSvg('<style></style>');
  style.text(`
    body { margin: 0; overflow: hidden; background: #f4f4f4; }
    #master-svg { width: 100vw; height: 100vh; }
    #camera {
      transition: transform 1s cubic-bezier(0.25, 1, 0.5, 1);
      transform-origin: 0 0;
      transform: translate(calc(50vw ${rootCamTranslateX}), calc(50vh ${rootCamTranslateY})) scale(${rootScale});
    }
    .fullscreen-diagram {
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.35s ease;
    }
    .child-diagram {
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.5s;
    }
    .child-diagram * {
      pointer-events: none;
    }
    .child-diagram-backdrop {
      pointer-events: none;
    }
    .child-diagram a,
    .child-diagram a * {
      pointer-events: all;
    }
    .child-diagram:has(:target),
    .child-diagram:target {
      opacity: 1;
      pointer-events: all;
    }
    a { cursor: pointer; }
    a:hover > g > rect, a:hover > g > polygon, a:hover > g > circle {
      stroke: #007bff !important;
      stroke-width: 3px !important;
    }
    ${cssRules.join('\n')}
    ${leafOverlayCssRules.join('\n')}
  `);
  finalSvg('svg').append(style);

  // Add the camera group
  const camera = finalSvg('<g id="camera"></g>');

  camera.append(rootDiagram.rootGroup);
  finalSvg('svg').append(camera);

  for (const overlay of leafOverlays) {
    const overlayGroup = finalSvg(`<g id="${overlay.overlayId}" class="fullscreen-diagram"></g>`);
    overlayGroup.append(finalSvg(`<rect x="0" y="0" width="100%" height="100%" fill="#f4f4f4"></rect>`));
    const contentGroup = finalSvg(
      `<svg x="0" y="0" width="100%" height="100%" viewBox="${overlay.viewBox.x} ${overlay.viewBox.y} ${overlay.viewBox.width} ${overlay.viewBox.height}" preserveAspectRatio="xMidYMid meet"></svg>`
    );
    contentGroup.append(overlay.diagram.rootGroup.contents().clone());
    if (overlay.simplifyConnections) {
      contentGroup.children('g').each((_: any, element: any) => {
        const group = finalSvg(element);
        const firstChild = group.children().first();
        const firstTag = firstChild.prop('tagName')?.toLowerCase();
        if ((firstTag === 'line' || firstTag === 'path') && group.children().length > 10) {
          group.children().each((__: any, child: any) => {
            const childElement = finalSvg(child);
            const childTag = childElement.prop('tagName')?.toLowerCase();

            if (childTag === 'line' || childTag === 'path') {
              if (!isConnectorWithinBounds(childElement, overlay.focusBounds)) {
                childElement.remove();
              }
              return;
            }

            if (childTag === 'text') {
              childElement.remove();
              return;
            }

            childElement.remove();
          });

          if (group.children().length === 0) {
            group.remove();
          }
        }
      });
    }
    overlayGroup.append(contentGroup);
    finalSvg('svg').append(overlayGroup);
  }

  // Add a "Zoom Out" / Reset button
  const resetBtn = finalSvg(`
    <a href="#">
      <g transform="translate(20, 20)">
        <rect width="100" height="40" rx="5" fill="#fff" stroke="#ccc" />
        <text x="50" y="25" text-anchor="middle" font-family="sans-serif" font-size="14">Reset View</text>
      </g>
    </a>
  `);
  finalSvg('svg').append(resetBtn);

  return {
    svg: finalSvg.html(),
    css: cssRules.join('\n')
  };
}
