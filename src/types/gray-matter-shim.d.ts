declare module "gray-matter" {
  type GrayMatterResult = {
    data?: Record<string, unknown>;
    content: string;
  };

  export default function matter(input: string): GrayMatterResult;
}
