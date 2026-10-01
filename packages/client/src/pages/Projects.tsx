import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Plus, FolderOpen, Edit2, Trash2, X, Key } from "lucide-react";

export default function Projects() {
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editProject, setEditProject] = useState<any>(null);

  useEffect(() => { loadProjects(); }, []);

  async function loadProjects() {
    try {
      const data = await api.getProjects();
      setProjects(data);
    } catch (e) {
      console.error("Failed to load projects:", e);
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this project?")) return;
    try {
      await api.deleteProject(id);
      loadProjects();
    } catch (e: any) {
      alert(e.message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="badge-info">Projects</span>
          <h1 className="mt-2 text-2xl font-bold text-gray-900">Projects</h1>
          <p className="text-gray-600 text-sm">Organize your API keys by project or team.</p>
        </div>
        <button onClick={() => { setEditProject(null); setShowForm(true); }} className="btn-primary w-full sm:w-auto">
          <Plus className="h-4 w-4" /> New Project
        </button>
      </div>

      {projects.length === 0 && !loading ? (
        <div className="card flex flex-col items-center justify-center py-12 text-center">
          <FolderOpen className="h-12 w-12 text-gray-300" />
          <h3 className="mt-4 text-lg font-medium text-gray-900">No Projects Yet</h3>
          <p className="mt-1 text-sm text-gray-500">Create your first project to organize API keys.</p>
          <button onClick={() => setShowForm(true)} className="btn-primary mt-4">Create Project</button>
        </div>
      ) : (
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <div key={project.id} className="card hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-primary-100">
                    <FolderOpen className="h-5 w-5 text-primary-600" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-gray-900 truncate">{project.name}</h3>
                    <p className="text-xs text-gray-500 truncate">{project.description || "No description"}</p>
                  </div>
                </div>
              </div>
              <div className="mt-4 flex items-center gap-4 text-xs text-gray-500">
                <span className="flex items-center gap-1"><Key className="h-3 w-3" /> {project.keyCount || 0} keys</span>
                <span className="truncate">{project.createdAt}</span>
              </div>
              <div className="mt-4 flex gap-2">
                <button onClick={() => { setEditProject(project); setShowForm(true); }} className="btn-secondary flex-1 text-xs py-1.5">
                  <Edit2 className="h-3 w-3" /> Edit
                </button>
                <button onClick={() => handleDelete(project.id)} className="btn-danger px-2 py-1.5">
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <ProjectForm project={editProject} onClose={() => setShowForm(false)} onSaved={() => { setShowForm(false); loadProjects(); }} />
      )}
    </div>
  );
}

function ProjectForm({ project, onClose, onSaved }: { project: any; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(project?.name || "");
  const [description, setDescription] = useState(project?.description || "");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (!name.trim()) return;
    setSaving(true);
    try {
      if (project?.id) {
        await api.updateProject(project.id, { name: name.trim(), description: description.trim() });
      } else {
        await api.createProject({ name: name.trim(), description: description.trim() });
      }
      onSaved();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" aria-label={project ? "Edit Project" : "New Project"}>
      <div className="w-full sm:max-w-md bg-white shadow-xl rounded-t-2xl sm:rounded-xl flex flex-col" style={{ maxHeight: "85dvh" }}>
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 sm:px-6 sm:py-4 flex-shrink-0">
          <h2 className="text-lg font-semibold text-gray-900">{project ? "Edit Project" : "New Project"}</h2>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-gray-100" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700">Name</label>
            <input className="input-field mt-1" placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Description</label>
            <textarea className="input-field mt-1" rows={3} placeholder="Optional description" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-col gap-2 border-t border-gray-200 px-4 py-3 sm:flex-row sm:justify-end sm:gap-3 sm:px-6 safe-area-bottom flex-shrink-0">
          <button onClick={onClose} className="btn-secondary w-full sm:w-auto">Cancel</button>
          <button onClick={handleSave} disabled={saving} className="btn-primary w-full sm:w-auto">
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
