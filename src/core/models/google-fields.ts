// Shared by the terminal and VS Code settings editors.
export const googleFields = [
  {
    key: "project",
    label: "Vertex AI project ID",
    kind: "string",
    placeholder: "my-project",
    note: "For ADC, enter your Google Cloud project ID before setting authentication.",
  },
  {
    key: "location",
    label: "Vertex AI location",
    kind: "string",
    placeholder: "global",
    note: "Defaults to global.",
  },
  {
    key: "auth",
    label: "Google authentication",
    kind: "string",
    placeholder: "apiKey or adc",
    note: "Use adc for Vertex AI with gcloud auth application-default login. Leave API key blank for ADC.",
  },
] as const;
