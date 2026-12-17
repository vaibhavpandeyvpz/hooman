// Windows and Linux x64 release artifacts, pinned by size and SHA-256.
export const windowsPackages = [
  {
    name: "Sherpa-ONNX CUDA",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-win-x64-cuda.tar.bz2",
    size: 607010805,
    sha: "86a80e72f1decb73cd287c811d95c9bacbd604c3957eefa51f53346484ec42e3",
    files: [
      "sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-win-x64-cuda/lib/onnxruntime.dll",
      "sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-win-x64-cuda/lib/onnxruntime_providers_cuda.dll",
      "sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-win-x64-cuda/lib/onnxruntime_providers_shared.dll",
      "sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-win-x64-cuda/lib/sherpa-onnx-c-api.dll",
    ],
  },
  {
    name: "nvidia-cublas-cu12",
    url: "https://files.pythonhosted.org/packages/70/61/7d7b3c70186fb651d0fbd35b01dbfc8e755f69fd58f817f3d0f642df20c3/nvidia_cublas_cu12-12.8.4.1-py3-none-win_amd64.whl",
    size: 567544208,
    sha: "47e9b82132fa8d2b4944e708049229601448aaad7e6f296f630f2d1a32de35af",
    files: ["nvidia/cublas/bin/cublas*.dll"],
  },
  {
    name: "nvidia-cuda-runtime-cu12",
    url: "https://files.pythonhosted.org/packages/30/a5/a515b7600ad361ea14bfa13fb4d6687abf500adc270f19e89849c0590492/nvidia_cuda_runtime_cu12-12.8.90-py3-none-win_amd64.whl",
    size: 944318,
    sha: "c0c6027f01505bfed6c3b21ec546f69c687689aad5f1a377554bc6ca4aa993a8",
    files: ["nvidia/cuda_runtime/bin/cudart64_12.dll"],
  },
  {
    name: "nvidia-cudnn-cu12",
    url: "https://files.pythonhosted.org/packages/3d/90/0bd6e586701b3a890fd38aa71c387dab4883d619d6e5ad912ccbd05bfd67/nvidia_cudnn_cu12-9.10.2.21-py3-none-win_amd64.whl",
    size: 692992268,
    sha: "c6288de7d63e6cf62988f0923f96dc339cea362decb1bf5b3141883392a7d65e",
    files: ["nvidia/cudnn/bin/*.dll"],
  },
  {
    name: "nvidia-cufft-cu12",
    url: "https://files.pythonhosted.org/packages/7d/ec/ce1629f1e478bb5ccd208986b5f9e0316a78538dd6ab1d0484f012f8e2a1/nvidia_cufft_cu12-11.3.3.83-py3-none-win_amd64.whl",
    size: 192216559,
    sha: "7a64a98ef2a7c47f905aaf8931b69a3a43f27c55530c698bb2ed7c75c0b42cb7",
    files: ["nvidia/cufft/bin/cufft64_11.dll"],
  },
];

export const linuxPackages = [
  {
    name: "Sherpa-ONNX CUDA",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-linux-x64-gpu.tar.bz2",
    sha: "2667bc0a9994d4cf07d3f212bf968a5bef7e4a2a989a80e689d345a9defd1cb1",
    size: 410709961,
    files: [
      "sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-linux-x64-gpu/lib/libonnxruntime.so",
      "sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-linux-x64-gpu/lib/libonnxruntime_providers_shared.so",
      "sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-linux-x64-gpu/lib/libsherpa-onnx-c-api.so",
      "sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-linux-x64-gpu/lib/libonnxruntime_providers_cuda.so",
    ],
  },
  {
    name: "nvidia-cublas-cu12",
    url: "https://files.pythonhosted.org/packages/dc/61/e24b560ab2e2eaeb3c839129175fb330dfcfc29e5203196e5541a4c44682/nvidia_cublas_cu12-12.8.4.1-py3-none-manylinux_2_27_x86_64.whl",
    size: 594346921,
    sha: "8ac4e771d5a348c551b2a426eda6193c19aa630236b418086020df5ba9667142",
    files: ["nvidia/cublas/lib/libcublas*.so.12"],
  },
  {
    name: "nvidia-cuda-runtime-cu12",
    url: "https://files.pythonhosted.org/packages/0d/9b/a997b638fcd068ad6e4d53b8551a7d30fe8b404d6f1804abf1df69838932/nvidia_cuda_runtime_cu12-12.8.90-py3-none-manylinux2014_x86_64.manylinux_2_17_x86_64.whl",
    size: 954765,
    sha: "adade8dcbd0edf427b7204d480d6066d33902cab2a4707dcfc48a2d0fd44ab90",
    files: ["nvidia/cuda_runtime/lib/libcudart.so.12"],
  },
  {
    name: "nvidia-cudnn-cu12",
    url: "https://files.pythonhosted.org/packages/ba/51/e123d997aa098c61d029f76663dedbfb9bc8dcf8c60cbd6adbe42f76d049/nvidia_cudnn_cu12-9.10.2.21-py3-none-manylinux_2_27_x86_64.whl",
    size: 706758467,
    sha: "949452be657fa16687d0930933f032835951ef0892b37d2d53824d1a84dc97a8",
    files: ["nvidia/cudnn/lib/libcudnn*.so.9"],
  },
  {
    name: "nvidia-cufft-cu12",
    url: "https://files.pythonhosted.org/packages/1f/13/ee4e00f30e676b66ae65b4f08cb5bcbb8392c03f54f2d5413ea99a5d1c80/nvidia_cufft_cu12-11.3.3.83-py3-none-manylinux2014_x86_64.manylinux_2_17_x86_64.whl",
    size: 193118695,
    sha: "4d2dd21ec0b88cf61b62e6b43564355e5222e4a3fb394cac0db101f2dd0d4f74",
    files: ["nvidia/cufft/lib/libcufft.so.11"],
  },
  {
    name: "nvidia-curand-cu12",
    url: "https://files.pythonhosted.org/packages/fb/aa/6584b56dc84ebe9cf93226a5cde4d99080c8e90ab40f0c27bda7a0f29aa1/nvidia_curand_cu12-10.3.9.90-py3-none-manylinux_2_27_x86_64.whl",
    size: 63619976,
    sha: "b32331d4f4df5d6eefa0554c565b626c7216f87a06a4f56fab27c3b68a830ec9",
    files: ["nvidia/curand/lib/libcurand.so.10"],
  },
];
