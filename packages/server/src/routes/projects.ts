import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { db, projects, apiKeys, eq } from "@ntk/db";

export const projectsRouter = Router();

// GET / - List all projects with API key counts
projectsRouter.get("/", (_req, res) => {
  try {
    const rows = db.select().from(projects).all();
    const keys = db.select().from(apiKeys).all();

    const keyCounts: Record<string, number> = {};
    for (const key of keys) {
      const pid = key.projectId || "default";
      keyCounts[pid] = (keyCounts[pid] || 0) + 1;
    }

    const result = rows.map((project: any) => ({
      ...project,
      keyCount: keyCounts[project.id] || 0,
    }));

    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST / - Create project
projectsRouter.post("/", (req, res) => {
  try {
    const { name, description, color } = req.body;

    if (!name) {
      return res.status(400).json({ error: "name is required" });
    }

    const id = uuidv4();
    const now = new Date().toISOString();

    const newProject = {
      id,
      name,
      description: description || null,
      color: color || null,
      createdAt: now,
      updatedAt: now,
    };

    db.insert(projects).values(newProject).run();

    res.status(201).json({ ...newProject, keyCount: 0 });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /:id - Update project
projectsRouter.put("/:id", (req, res) => {
  try {
    const existing = db.select().from(projects).where(eq(projects.id, req.params.id)).get();
    if (!existing) {
      return res.status(404).json({ error: "Project not found" });
    }

    const { name, description, color } = req.body;
    const updates: any = { updatedAt: new Date().toISOString() };

    if (name !== undefined) updates.name = name;
    if (description !== undefined) updates.description = description;
    if (color !== undefined) updates.color = color;

    db.update(projects).set(updates).where(eq(projects.id, req.params.id)).run();

    // Compute keyCount for the updated project
    const keys = db.select().from(apiKeys).all();
    const keyCount = keys.filter((k: any) => k.projectId === req.params.id).length;

    const updated = db.select().from(projects).where(eq(projects.id, req.params.id)).get();
    res.json({ ...updated, keyCount });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /:id - Delete project
projectsRouter.delete("/:id", (req, res) => {
  try {
    const existing = db.select().from(projects).where(eq(projects.id, req.params.id)).get();
    if (!existing) {
      return res.status(404).json({ error: "Project not found" });
    }

    // Unassign keys from this project
    db.update(apiKeys)
      .set({ projectId: null })
      .where(eq(apiKeys.projectId, req.params.id))
      .run();

    db.delete(projects).where(eq(projects.id, req.params.id)).run();

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});