// Estimates for the benchmark: compute, energy and mobile download energy. Every number here is an ESTIMATE built
// from the stated assumptions below; change them on the command line (see bench.mjs --help) or in this file.
// Sources are listed next to each figure and in the README section "Image compression mode (experimental)".

export const ASSUMPTIONS = {
  // Forward pass cost of a dense or mixture-of-experts transformer: about 2 FLOPs per active parameter per token
  // (Kaplan et al. 2020, "Scaling Laws for Neural Language Models", section 2.1). Prompt tokens (including image
  // tokens) and completion tokens (including reasoning tokens) are counted alike; attention cost is ignored.
  // xAI does not publish Grok 4.7's size. 1e11 active parameters is an order-of-magnitude PLACEHOLDER, not a fact.
  activeParams: 1e11,
  // NVIDIA H100 SXM: 989 TFLOPS dense BF16 tensor throughput, up to 700 W (nvidia.com/en-us/data-center/h100).
  // Assumed 30 % utilisation (model FLOPs utilisation) during generation.
  h100: { name: "NVIDIA H100 SXM", peakFlops: 989e12, utilisation: 0.3, watts: 700 },
  // A modern Dell laptop CPU, e.g. Intel Core Ultra 7 165H (Processor Base Power 28 W). Assumed 1 TFLOPS peak FP32
  // across all cores and 30 % utilisation. Hypothetical: such a model does not run on a laptop CPU.
  cpu: { name: "Intel Core Ultra 7 165H (Dell laptop class)", peakFlops: 1e12, utilisation: 0.3, watts: 28 },
  // Rendering on a phone: the render time measured on this machine times a slowdown factor, at the power of one busy
  // big CPU core. Both are assumptions.
  phone: { renderSlowdown: 3, cpuWatts: 2 },
  // LTE download power model of Huang et al., "A Close Examination of Performance and Power Characteristics of 4G LTE
  // Networks", MobiSys 2012, Table 4: P = alpha_d * throughput + beta, alpha_d = 51.97 mW/Mbps, beta = 1288.04 mW.
  // Assumed downlink throughput 10 Mbps. The tail (1060 mW for 11.576 s, Table 3) and promotion (1210.7 mW for 260 ms)
  // are the same for both downloads and are reported separately, not added.
  lte: { alphaD_mW_per_Mbps: 51.97, beta_mW: 1288.04, throughputMbps: 10, tail_mW: 1060, tail_s: 11.576, promo_mW: 1210.7, promo_s: 0.2601 },
};

/** Estimated FLOPs to generate one output: 2 x active parameters x (prompt + completion tokens). */
export function generationFlops(promptTokens, completionTokens, activeParams = ASSUMPTIONS.activeParams) {
  const t = (Number(promptTokens) || 0) + (Number(completionTokens) || 0);
  return 2 * activeParams * t;
}

/** Estimated joules to run a number of FLOPs on a device {peakFlops, utilisation, watts}. */
export function joulesForFlops(flops, dev) {
  return (flops / (dev.peakFlops * dev.utilisation)) * dev.watts;
}

/** Estimated joules for an LTE download of a number of bytes (data transfer energy only, tail excluded). */
export function lteDownloadJoules(bytes, lte = ASSUMPTIONS.lte) {
  const seconds = (bytes * 8) / (lte.throughputMbps * 1e6);
  const watts = (lte.alphaD_mW_per_Mbps * lte.throughputMbps + lte.beta_mW) / 1000;
  return watts * seconds;
}

/** LTE radio overhead per download that is the same for any size (promotion + tail), in joules. */
export function lteFixedJoules(lte = ASSUMPTIONS.lte) {
  return (lte.promo_mW * lte.promo_s + lte.tail_mW * lte.tail_s) / 1000;
}

/** Estimated joules to render on a phone, from a render time measured on this machine in milliseconds. */
export function phoneRenderJoules(renderMs, phone = ASSUMPTIONS.phone) {
  return (renderMs / 1000) * phone.renderSlowdown * phone.cpuWatts;
}

export const toWh = (j) => j / 3600;
