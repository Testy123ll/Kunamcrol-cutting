import { plan, type PlannerOptions, type PlanResult } from "@/lib/planner";

self.onmessage = (e: MessageEvent<{ requestId: number; options: PlannerOptions }>) => {
  const { requestId, options } = e.data;
  const result: PlanResult = plan(options);
  self.postMessage({ requestId, result });
};
