const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..", "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

test("UI and startup messages use AI STUDIO branding", () => {
  for (const relativePath of [
    "windows.bat",
    "linux.sh",
    "mac.sh",
    "app/frontend/index.html",
    "scripts/server/serve.cjs",
    "scripts/build/build_from_source.sh",
    "scripts/setup/setup.ps1",
    "scripts/setup/setup.sh",
    "scripts/setup/setup-coreml-npu.sh",
    "scripts/setup/setup-openvino-npu.ps1",
    "scripts/setup/setup-openvino-npu.sh",
    "scripts/setup/setup-whisper.ps1",
  ]) {
    assert.doesNotMatch(read(relativePath), /uncensored[ -]ai[ -]studio/i, relativePath);
  }
  assert.match(read("app/frontend/index.html"), /<title>AI STUDIO<\/title>/);
  assert.doesNotMatch(read("app/frontend/src/components/ModelManager.jsx"), /label:\s*"uncensored"/i);
});

test("FLUX bundles are validated and launched with separate components", () => {
  const server = read("scripts/server/serve.cjs");
  const manager = read("app/frontend/src/components/ModelManager.jsx");
  const api = read("app/frontend/src/services/api.js");
  const readme = read("README.md");

  assert.match(server, /function getFluxModelConfig\(modelPath\)/);
  assert.match(server, /manifest\.type !== "flux"/);
  assert.match(server, /"--diffusion-model", fluxModel\.diffusionModel/);
  assert.match(server, /"--clip_l", fluxModel\.clipL/);
  assert.match(server, /"--t5xxl", fluxModel\.t5xxl/);
  assert.match(server, /"--vae", fluxModel\.vae/);
  assert.match(server, /"--sampling-method", fluxModel \? "euler"/);
  assert.match(server, /getFluxModelConfig\(modelPath\) && requestedType === "apple-npu"/);
  assert.match(server, /function startFluxBundleDownload\(bundleId\)/);
  assert.match(server, /\/api\/download-flux-model/);
  assert.match(server, /t5xxl_fp8_e4m3fn\.safetensors/);
  assert.match(server, /flux1-schnell-Q4_0\.gguf/);
  assert.match(server, /"flux1-dev-q4"/);
  assert.match(server, /flux1-dev-Q4_0\.gguf/);
  assert.match(server, /fluxModel\?\.variant === "1-dev"/);
  assert.match(manager, /startsWith\("FLUX\."\)/);
  assert.match(manager, /bundleId: "flux1-schnell-q4"/);
  assert.match(manager, /bundleId: "flux1-dev-q4"/);
  assert.match(manager, /non-commercial, non-production use/);
  assert.match(manager, /FLUX\.1-dev\/blob\/main\/LICENSE\.md/);
  assert.match(manager, /isFlux1DevModel \? 20/);
  assert.match(manager, /File \$\{status\.bundle\.current\}\/\$\{status\.bundle\.total\}/);
  assert.match(api, /export async function downloadFluxModel\(modelId\)/);
  assert.match(manager, /Compatible Backend Required/);
  assert.match(readme, /"variant": "schnell"/);
  assert.match(readme, /FLUX\.1-dev Q4_0 \| Yes/);
  assert.match(server, /"flux3-klein-q4"/);
  assert.match(server, /"--llm", fluxModel\.llm/);
  assert.match(server, /"--vae-format", "flux2"/);
  assert.match(manager, /FLUX\.3 Image Klein Q4_K_M/);
  assert.match(manager, /FLUX Kommunity License/);
  assert.match(manager, /isFlux3Model \? 16 : isFlux1DevModel \? 20 : 4/);
});

test("text-to-image sends seed and sampling settings to sdapi", async () => {
  const api = read("app/frontend/src/services/api.js");
  assert.match(api, /\/sdapi\/v1\/txt2img/);
  assert.doesNotMatch(api, /\/v1\/images\/generations/);

  const calls = [];
  const originalFetch = global.fetch;
  const originalWindow = global.window;
  global.window = { location: { protocol: "http:" } };
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        images: ["iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII="],
      }),
    };
  };

  try {
    const moduleUrl = `${pathToFileURL(path.join(root, "app/frontend/src/services/api.js")).href}?regression-test`;
    const { generateImage } = await import(moduleUrl);
    const result = await generateImage("a rocket", "", {
      width: 640,
      height: 384,
      steps: 17,
      cfgScale: 6.5,
      seed: 123456,
      sampler: "euler_a",
    }, "model.safetensors", null);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/sdapi/v1/txt2img");
    const body = JSON.parse(calls[0].options.body);
    assert.deepEqual({
      width: body.width,
      height: body.height,
      steps: body.steps,
      cfg_scale: body.cfg_scale,
      seed: body.seed,
      sampler_name: body.sampler_name,
    }, {
      width: 640,
      height: 384,
      steps: 17,
      cfg_scale: 6.5,
      seed: 123456,
      sampler_name: "euler_a",
    });
    assert.equal(result.seed, 123456);
  } finally {
    global.fetch = originalFetch;
    global.window = originalWindow;
  }
});

test("face-preserving edits send a mask or reference image at the base image size", async () => {
  const calls = [];
  const originalFetch = global.fetch;
  const originalWindow = global.window;
  global.window = { location: { protocol: "http:" } };
  global.fetch = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        images: ["iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII="],
      }),
    };
  };

  try {
    const moduleUrl = `${pathToFileURL(path.join(root, "app/frontend/src/services/api.js")).href}?edit-regression-test`;
    const { generateImage } = await import(moduleUrl);
    const constraints = { width: 512, height: 512, steps: 20, cfgScale: 7, seed: 1, sampler: "euler_a", denoisingStrength: 0.8 };
    const base = "data:image/png;base64,BASE";

    await generateImage("red jacket", "", constraints, "model.safetensors", base, null, undefined,
      { mode: "inpaint", mask: "data:image/png;base64,MASK", width: 384, height: 512 });
    await generateImage("make the jacket red", "", constraints, "flux1-kontext-dev-q4", base, null, undefined,
      { mode: "instruct", width: 384, height: 512 });

    assert.equal(calls[0].url, "/sdapi/v1/img2img");
    assert.deepEqual(calls[0].body.init_images, ["BASE"]);
    assert.equal(calls[0].body.mask, "MASK");
    assert.equal(calls[0].body.inpainting_mask_invert, 0);
    assert.equal(calls[0].body.denoising_strength, 0.8);
    assert.deepEqual([calls[0].body.width, calls[0].body.height], [384, 512]);

    assert.equal(calls[1].url, "/sdapi/v1/txt2img");
    assert.deepEqual(calls[1].body.extra_images, ["BASE"]);
    assert.equal(calls[1].body.init_images, undefined);
    assert.deepEqual([calls[1].body.width, calls[1].body.height], [384, 512]);
  } finally {
    global.fetch = originalFetch;
    global.window = originalWindow;
  }
});

test("edit size keeps the base image aspect ratio on a 64px grid", async () => {
  const { computeEditSize } = await import(pathToFileURL(path.join(root, "app/frontend/src/utils/faceMask.js")).href);
  assert.deepEqual(computeEditSize(1200, 1600, 512), { width: 384, height: 512 });
  assert.deepEqual(computeEditSize(1920, 1080, 1024), { width: 1024, height: 576 });
  assert.deepEqual(computeEditSize(30, 3000, 512), { width: 64, height: 512 });
});

test("FLUX.1 Kontext bundle launches as an offloaded edit model", () => {
  const server = read("scripts/server/serve.cjs");
  const manager = read("app/frontend/src/components/ModelManager.jsx");
  assert.match(server, /"flux1-kontext-q4"/);
  assert.match(server, /variant: "1-kontext"/);
  assert.match(server, /manifest\.variant === "1-kontext"/);
  assert.match(server, /fluxModel\?\.variant === "1-kontext"[\s\S]*?"--offload-to-cpu"/);
  assert.match(server, /"\.wasm": "application\/wasm"/);
  assert.match(manager, /bundleId: "flux1-kontext-q4"/);
  assert.match(manager, /FLUX\.1-Kontext-dev\/blob\/main\/LICENSE\.md/);
});

test("slow image generation has no fixed proxy timeout and blocks destructive restarts", () => {
  const server = read("scripts/server/serve.cjs");
  assert.match(server, /function proxyImageBackendRequest[\s\S]*?timeout:\s*0/);
  assert.match(server, /if \(generationState\.active\)[\s\S]*?Image generation is in progress/);
});

test("Windows OpenVINO setup only accepts Intel NPUs and remains optional", () => {
  const setup = read("scripts/setup/setup.ps1");
  const openvino = read("scripts/setup/setup-openvino-npu.ps1");
  assert.match(setup, /function Get-IntelOpenVinoNpu/);
  assert.match(setup, /Intel.*AI Boost\|NPU/);
  assert.match(setup, /Continuing with the available GPU\/CPU backends/);
  assert.match(openvino, /Intel.*AI Boost\|NPU/);
  assert.doesNotMatch(setup, /\$_.Name -match "NPU"/);
  assert.doesNotMatch(openvino, /\$_.Name -match "NPU"/);
});

test("macOS launch and setup detect Apple Silicon even under Rosetta", () => {
  for (const relativePath of [
    "mac.sh",
    "scripts/setup/setup.sh",
    "scripts/setup/setup-llama.sh",
    "scripts/setup/setup-whisper.sh",
    "scripts/setup/setup-coreml-npu.sh",
  ]) {
    assert.match(read(relativePath), /hw\.optional\.arm64/, relativePath);
  }
  assert.match(read("linux.sh"), /EXPECTED_SD_BACKEND_VERSION="master-968-8cd731e"/);
  assert.match(read("mac.sh"), /EXPECTED_SD_BACKEND_VERSION="master-968-8cd731e"/);
  assert.match(read("scripts/setup/setup.sh"), /INSTALLED_NODE_ARCH/);
});

test("Linux setup detects required libraries and rejects mixed ROCm Vulkan files", () => {
  const setup = read("scripts/setup/setup.sh");
  assert.match(setup, /libgomp\.so\.1/);
  assert.match(setup, /libvulkan\.so\.1/);
  assert.match(setup, /hipblas\|rocblas\|amdhip/);
  assert.match(setup, /SD_RELEASE="master-968-8cd731e"/);
  assert.match(setup, /\.backend-version/);
  assert.match(setup, /rm -f "\$VULKAN_BACKEND_DIR"\/sd-vulkan/);
});

test("Windows launcher remains ASCII-safe for cmd.exe", () => {
  const launcher = fs.readFileSync(path.join(root, "windows.bat"));
  assert.equal([...launcher].some((byte) => byte > 0x7f), false);
  assert.match(launcher.toString("ascii"), /EXPECTED_SD_BACKEND_VERSION=master-968-8cd731e/);
});

test("Windows Vulkan setup repairs issue 10 runtime and RX 580 backend failures", () => {
  const setup = read("scripts/setup/setup.ps1");
  const server = read("scripts/server/serve.cjs");

  assert.match(setup, /https:\/\/aka\.ms\/vc14\/vc_redist\.x64\.exe/);
  assert.match(setup, /VCOMP140\.dll/);
  assert.match(setup, /master-968-8cd731e\/sd-master-8cd731e-bin-win-vulkan-x64\.zip/);
  assert.match(setup, /\.backend-version/);

  assert.match(server, /backendName === "vulkan"[\s\S]*?getPreferredVulkanBackendName\(\)/);
  assert.match(server, /0xC0000135/);
  assert.match(server, /Microsoft Visual C\+\+ runtime/);
});

test("Windows setup repairs issue 44 illegal instructions and RTX 50 CUDA runtime", () => {
  const setup = read("scripts/setup/setup.ps1");
  const server = read("scripts/server/serve.cjs");

  assert.match(setup, /master-968-8cd731e\/sd-master-8cd731e-bin-win-cuda12-x64\.zip/);
  assert.match(setup, /master-968-8cd731e\/cudart-sd-bin-win-cu12-x64\.zip/);
  assert.match(setup, /master-968-8cd731e\/sd-master-8cd731e-bin-win-cpu-x64\.zip/);
  assert.doesNotMatch(setup, /cudart-llama-bin-win-cuda-12\.4-x64/);

  assert.match(server, /3221225501/);
  assert.match(server, /0xC000001D: illegal CPU instruction/);
  assert.match(server, /runtime-dispatched Windows backend/);
});

test("Kokoro setup uses pinned online dependencies and skips optional CUDA payloads", () => {
  for (const relativePath of ["scripts/setup/setup-tts.ps1", "scripts/setup/setup-tts.sh"]) {
    const setup = read(relativePath);
    assert.match(setup, /ONNXRUNTIME_NODE_INSTALL_CUDA/);
    assert.match(setup, /prefer-online/);
    assert.match(setup, /\bci\b/);
    assert.doesNotMatch(setup, /prefer-offline/);
  }
});

test("model imports retry locked files and explain large-drive failures", () => {
  const server = read("scripts/server/serve.cjs");
  assert.match(server, /function withFileRetrySync/);
  assert.match(server, /function replaceFileWithRetry/);
  assert.match(server, /fs\.openSync\(tempPath, "w"\)/);
  assert.match(server, /FAT32 files are limited to 4 GB/);
  assert.match(server, /ensureStorageCapacity\(targetDir/);
});

test("CoreML setup installs and validates PyTorch", () => {
  const setup = read("scripts/setup/setup-coreml-npu.sh");
  assert.match(setup, /pip install torch/);
  assert.match(setup, /import torch/);
});

test("image generator exposes the wired negative prompt", () => {
  const generator = read("app/frontend/src/components/Generator.jsx");
  assert.match(generator, /Negative Prompt \(Optional\)/);
  assert.match(generator, /value=\{negativePrompt\}/);
  assert.match(generator, /setNegativePrompt\(e\.target\.value\)/);
});

test("text chat accepts document attachments without requiring a vision model", () => {
  const chat = read("app/frontend/src/components/TextChat.jsx");
  assert.match(chat, /disabled=\{!status\.ready \|\| isBusy\}/);
  assert.match(chat, /type: "document"/);
  assert.match(chat, /if \(!supportsVision\)[\s\S]*?Vision Model Required/);
});
