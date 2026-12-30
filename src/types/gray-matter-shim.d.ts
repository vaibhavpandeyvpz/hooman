declare module "gray-matter" {
  type GrayMatterResult = {
    content: string;
    data?: Record<string, unknown>;
  };

  export default function matter(
    input: string,
    options?: { strict?: boolean; safeLoad?: boolean },
  ): GrayMatterResult;
}
