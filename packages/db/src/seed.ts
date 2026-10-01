import { db } from "./connection";
import { projects, appSettings } from "./schema";

const DEMO_PROJECTS = [
  { id: "proj-1", name: "NTK Voice Studio", color: "#3B82F6" },
  { id: "proj-2", name: "OpenCode", color: "#10B981" },
  { id: "proj-3", name: "NTK Income Radar", color: "#8B5CF6" },
  { id: "proj-4", name: "Experiments", color: "#F59E0B" },
  { id: "proj-5", name: "Personal", color: "#6B7280" },
];

export function seedDatabase() {
  try {
    const existingSettings = db.select().from(appSettings).get();
    if (!existingSettings) {
      db.insert(appSettings).values({
        id: "default",
        healthCheckEnabled: false,
        healthCheckIntervalMinutes: 60,
        defaultTimeoutMs: 30000,
        maxConcurrentTests: 3,
        theme: "system",
        demoMode: false,
      }).run();
    }
    
    const existingProjects = db.select().from(projects).all();
    if (existingProjects.length === 0) {
      for (const proj of DEMO_PROJECTS) {
        db.insert(projects).values(proj).run();
      }
    }
    
    console.log("Database seeded successfully");
  } catch (error) {
    console.error("Database seeding failed:", error);
  }
}
