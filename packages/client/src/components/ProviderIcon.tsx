const PROVIDER_COLORS: Record<string, { bg: string; text: string; letter: string }> = {
  openai: { bg: "bg-green-100", text: "text-green-700", letter: "O" },
  "google-gemini": { bg: "bg-blue-100", text: "text-blue-700", letter: "G" },
  anthropic: { bg: "bg-orange-100", text: "text-orange-700", letter: "A" },
  openrouter: { bg: "bg-gray-800", text: "text-white", letter: "OR" },
  "opencode-zen": { bg: "bg-blue-600", text: "text-white", letter: "Z" },
  groq: { bg: "bg-red-100", text: "text-red-700", letter: "GQ" },
  xai: { bg: "bg-black", text: "text-white", letter: "X" },
  cerebras: { bg: "bg-orange-100", text: "text-orange-700", letter: "CB" },
  nvidia: { bg: "bg-green-700", text: "text-white", letter: "NV" },
  mistral: { bg: "bg-purple-100", text: "text-purple-700", letter: "Mi" },
  deepseek: { bg: "bg-blue-100", text: "text-blue-700", letter: "DS" },
  cohere: { bg: "bg-teal-100", text: "text-teal-700", letter: "Co" },
  together: { bg: "bg-indigo-100", text: "text-indigo-700", letter: "T" },
  fireworks: { bg: "bg-orange-100", text: "text-orange-700", letter: "FW" },
  deepinfra: { bg: "bg-cyan-100", text: "text-cyan-700", letter: "DI" },
  huggingface: { bg: "bg-yellow-100", text: "text-yellow-700", letter: "HF" },
  cloudflare: { bg: "bg-orange-100", text: "text-orange-700", letter: "CF" },
  replicate: { bg: "bg-gray-100", text: "text-gray-700", letter: "Re" },
  perplexity: { bg: "bg-blue-100", text: "text-blue-700", letter: "Px" },
  moonshot: { bg: "bg-indigo-100", text: "text-indigo-700", letter: "Mo" },
  zai: { bg: "bg-green-100", text: "text-green-700", letter: "Z" },
  alibaba: { bg: "bg-orange-100", text: "text-orange-700", letter: "QW" },
  siliconflow: { bg: "bg-blue-100", text: "text-blue-700", letter: "SF" },
  "azure-openai": { bg: "bg-blue-100", text: "text-blue-700", letter: "Az" },
  "aws-bedrock": { bg: "bg-orange-100", text: "text-orange-700", letter: "AW" },
  "google-vertex": { bg: "bg-blue-100", text: "text-blue-700", letter: "GV" },
  "custom-openai": { bg: "bg-gray-100", text: "text-gray-700", letter: "C" },
  "custom-provider": { bg: "bg-gray-100", text: "text-gray-700", letter: "C" },
};

interface ProviderIconProps {
  providerId: string;
  providerName?: string;
  size?: "sm" | "md" | "lg";
}

export default function ProviderIcon({ providerId, providerName, size = "md" }: ProviderIconProps) {
  const config = PROVIDER_COLORS[providerId] || { bg: "bg-gray-100", text: "text-gray-700", letter: providerName?.substring(0, 2) || "?" };
  const sizeClasses = size === "sm" ? "h-6 w-6 text-[10px]" : size === "md" ? "h-10 w-10 text-sm" : "h-14 w-14 text-lg";
  
  return (
    <div className={`flex items-center justify-center rounded-xl font-bold ${config.bg} ${config.text} ${sizeClasses}`}>
      {config.letter}
    </div>
  );
}
