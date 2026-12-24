/// <reference types="@webgpu/types" />
"use client";

import { useEffect, useRef, useState } from "react";
import { triangleMesh } from "@/lib/mesh";
import { packWebGpuMesh } from "@/lib/webgpu-mesh";
import { cn } from "@moritzbrantner/ui/lib/cn";
import { Lab, Note, viewportClass } from "./lab";
import SHADER from "./triangle.wgsl";

type WebGpuStatus = "checking" | "rendered" | "unavailable" | "error";

const statusCopy: Record<WebGpuStatus, string> = {
  checking: "Looking for a WebGPU adapter",
  rendered: "Drawn with WebGPU",
  unavailable:
    "This browser offers no WebGPU, so this view stays empty. The other views on this site use WebGL.",
  error: "WebGPU is present, but the triangle could not be drawn.",
};

export function BrowserWebGpuLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<WebGpuStatus>("checking");

  useEffect(() => {
    let active = true;
    let context: GPUCanvasContext | null = null;
    let device: GPUDevice | null = null;

    const render = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      if (!navigator.gpu) {
        setStatus("unavailable");
        return;
      }

      const adapter = await navigator.gpu.requestAdapter();
      if (!active) return;
      if (!adapter) {
        setStatus("unavailable");
        return;
      }

      const nextDevice = await adapter.requestDevice();
      if (!active) {
        nextDevice.destroy();
        return;
      }
      device = nextDevice;

      context = canvas.getContext("webgpu");
      if (!context) {
        setStatus("unavailable");
        return;
      }

      const pixelRatio = Math.min(window.devicePixelRatio, 2);
      canvas.width = Math.max(1, Math.floor(canvas.clientWidth * pixelRatio));
      canvas.height = Math.max(1, Math.floor(canvas.clientHeight * pixelRatio));

      const format = navigator.gpu.getPreferredCanvasFormat();
      context.configure({ device, format, alphaMode: "opaque" });

      const packed = packWebGpuMesh(triangleMesh);
      const vertexBuffer = device.createBuffer({
        label: "3d-lab browser triangle vertices",
        size: packed.vertices.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(vertexBuffer, 0, packed.vertices);

      const indexBuffer = device.createBuffer({
        label: "3d-lab browser triangle indices",
        size: packed.indices.byteLength,
        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(indexBuffer, 0, packed.indices);

      const shader = device.createShaderModule({
        label: "3d-lab browser comparison shader",
        code: SHADER,
      });
      const pipeline = device.createRenderPipeline({
        label: "3d-lab browser comparison pipeline",
        layout: "auto",
        vertex: {
          module: shader,
          entryPoint: "vs_main",
          buffers: [
            {
              arrayStride: 12,
              attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }],
            },
          ],
        },
        fragment: {
          module: shader,
          entryPoint: "fs_main",
          targets: [{ format }],
        },
        primitive: { topology: "triangle-list" },
      });

      const encoder = device.createCommandEncoder({ label: "3d-lab browser comparison encoder" });
      const pass = encoder.beginRenderPass({
        label: "3d-lab browser comparison pass",
        colorAttachments: [
          {
            view: context.getCurrentTexture().createView(),
            clearValue: { r: 0.047, g: 0.067, b: 0.102, a: 1 },
            loadOp: "clear",
            storeOp: "store",
          },
        ],
      });
      pass.setPipeline(pipeline);
      pass.setVertexBuffer(0, vertexBuffer);
      pass.setIndexBuffer(indexBuffer, "uint32");
      pass.drawIndexed(packed.indices.length);
      pass.end();
      device.queue.submit([encoder.finish()]);

      if (active) setStatus("rendered");
    };

    render().catch(() => {
      if (active) setStatus("error");
    });

    return () => {
      active = false;
      context?.unconfigure();
      device?.destroy();
    };
  }, []);

  return (
    <Lab
      id="browser-webgpu-heading"
      title="Raw WebGPU"
      viewport={
        <>
          <canvas
            ref={canvasRef}
            className={cn(viewportClass, "touch-auto h-80 sm:h-80")}
            aria-label="Raw browser WebGPU rendering of the indexed triangle"
          />
          <p role="status" className="text-sm text-muted-foreground">
            {statusCopy[status]}
          </p>
        </>
      }
      controls={
        <>
          <Note title="Everything one triangle needs">
            <ol className="grid list-decimal gap-1 pl-5 text-muted-foreground">
              <li>Adapter and device</li>
              <li>Canvas context</li>
              <li>Vertex and index buffers</li>
              <li>Shader and render pipeline</li>
              <li>
                Render pass with <code>drawIndexed</code>
              </li>
            </ol>
          </Note>
          <div className="grid gap-2">
            <h3 className="text-sm font-medium">Shader</h3>
            <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-5">
              {SHADER.trim()}
            </pre>
          </div>
        </>
      }
    />
  );
}
