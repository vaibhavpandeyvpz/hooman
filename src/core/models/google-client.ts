import { GoogleGenAI } from "@google/genai";
import type { GoogleProviderOptions } from "./types.js";

// Both Strands and the transcription worker must use the selected API.
// Explicit project and location also keep Vertex requests on ADC.
export function googleClient({
  auth,
  project,
  location = "global",
  apiKey,
}: GoogleProviderOptions) {
  if (auth === "adc") {
    if (
      !project ||
      !/^[a-z0-9][a-z0-9-]*$/.test(project) ||
      !/^([a-z0-9-]+)$/.test(location) ||
      apiKey
    )
      throw Error(
        "Google ADC needs a project, a valid location and no API key.",
      );
    const region = location === "global" ? "" : location + "-";
    return new GoogleGenAI({
      vertexai: true,
      project,
      location,
      httpOptions: {
        baseUrl: "https://" + region + "aiplatform.googleapis.com",
      },
    });
  }
  if (!apiKey) throw Error("Set the Google API key or configure ADC.");
  return new GoogleGenAI({
    apiKey,
    vertexai: false,
    httpOptions: { baseUrl: "https://generativelanguage.googleapis.com" },
  });
}
