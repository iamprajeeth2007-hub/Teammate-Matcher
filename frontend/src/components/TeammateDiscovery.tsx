import { FormEvent, ReactNode, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, q, supabase } from '../lib/supabase';
import { useAuth } from '../context/auth';
import { Btn, Card, Chip, Empty, ErrorBox, Icon, Input, Score, Select } from './ui';

type Requirement = { name: string; importance: number; is_technology?: boolean };
type Analysis = {
  project_category: string;
  suggested_team_size: number;
  required_skills: Requirement[];
  optional_skills: Requirement[];
  recommended_roles: string[];
  preferred_interests: string[];
  experience_preferences: string[];
  preferred_experience?: string[];
};
type Recommendation = {
  student_id: string;
  name: string;
  avatar_url?: string | null;
  college: string;
  department: string;
  location: string;
  bio: string;
  skills: Record<string, string>;
  interests: string[];
  experience: { title: string; description: string; tech: string[]; year?: number | null; url?: string | null }[];
  experience_count: number;
  availability_hours: number | null;
  score?: number;
  matching_skills?: string[];
  missing_skills?: string[];
  matching_optional_skills?: string[];
  missing_optional_skills?: string[];
  matching_interests?: string[];
  matching_roles?: string[];
  relevant_experience?: string[];
  breakdown?: Record<string, number>;
  suggested_contribution?: string;
  explanation?: string;
  match?: Recommendation | null;
};
type DiscoveryResponse = { total: number; page: number; page_size: number; total_pages: number; has_next: boolean; items: Recommendation[] };
type AnalysisResponse = { analysis: Analysis; items: Recommendation[]; total: number; page: number; page_size: number; total_pages: number };
type Project = { id: string; title: string; short_description: string | null; description: string | null; problem_statement: string | null; category: string | null; open_positions: number };
type Filters = {
  q: string;
  skills: string[];
  skill_mode: 'ANY' | 'ALL';
  colleges: string[];
  departments: string[];
  interests: string[];
  experience_level: string;
  availability_min: string;
  availability_max: string;
  preferred_roles: string[];
  locations: string[];
  sort_by: 'match' | 'name' | 'availability' | 'experience';
  sort_order: 'asc' | 'desc';
};
type FilterKey = 'skills' | 'colleges' | 'departments' | 'interests' | 'preferred_roles' | 'locations';
type FilterOptions = { skills: string[]; interests: string[]; colleges: string[]; departments: string[]; locations: string[]; preferred_roles: string[] };
type ChatMessage = { id: number; role: 'user' | 'assistant'; text?: string; analysis?: Analysis };

const INITIAL_FILTERS: Filters = {
  q: '', skills: [], skill_mode: 'ANY', colleges: [], departments: [], interests: [],
  experience_level: '', availability_min: '', availability_max: '', preferred_roles: [],
  locations: [], sort_by: 'match', sort_order: 'desc',
};
const FOLLOW_UPS = [
  'Find more experienced students.',
  'Prefer students from REVA.',
  'Require both Python and SQL.',
  'Replace the frontend role with a UI/UX designer.',
];

function descriptionFor(project: Project) {
  return [project.short_description, project.description, project.problem_statement].filter(Boolean).join('\n\n');
}

function summaryFor(analysis: Analysis) {
  return [
    `I’ve translated your requirements into a ${analysis.project_category} project for a team of ${analysis.suggested_team_size}.`,
    `Required skills: ${analysis.required_skills.map((skill) => skill.name).join(', ') || 'None identified'}.`,
    analysis.recommended_roles.length ? `Preferred roles: ${analysis.recommended_roles.join(', ')}.` : '',
    (analysis.experience_preferences.length || analysis.preferred_experience?.length)
      ? `Experience: ${(analysis.experience_preferences.length ? analysis.experience_preferences : analysis.preferred_experience || []).join(', ')}.` : '',
    analysis.preferred_interests.length ? `Interests: ${analysis.preferred_interests.join(', ')}.` : '',
    analysis.optional_skills.length ? `Optional skills: ${analysis.optional_skills.map((skill) => skill.name).join(', ')}.` : '',
  ].filter(Boolean).join('\n');
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('');
}

function selectHighlights(items: Recommendation[]) {
  const distinct = new Set<string>();
  const take = (key: string, label: string, score: (item: Recommendation) => number) => {
    const item = [...items].sort((a, b) => score(b) - score(a) || (b.score || 0) - (a.score || 0) || a.student_id.localeCompare(b.student_id))
      .find((candidate) => !distinct.has(candidate.student_id));
    if (!item) return null;
    distinct.add(item.student_id);
    return { key, label, item };
  };
  const bySkills = (item: Recommendation) => item.breakdown?.skills || 0;
  const byExperience = (item: Recommendation) => item.breakdown?.experience || 0;
  const byCoverage = (item: Recommendation) => (item.matching_skills?.length || 0) + (item.matching_optional_skills?.length || 0);
  return [
    items[0] ? (distinct.add(items[0].student_id), { key: 'overall', label: 'Best overall match', item: items[0] }) : null,
    take('technical', 'Best technical match', bySkills),
    take('complementary', 'Best complementary skills', byCoverage),
    take('experience', 'Best experience match', byExperience),
  ].filter((entry): entry is { key: string; label: string; item: Recommendation } => Boolean(entry));
}

function Group({ title, children, count }: { title: string; children: ReactNode; count?: number }) {
  return <details open className="border-b border-slate-100 py-3 last:border-0">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold text-slate-800">
      <span>{title}</span><span className="flex items-center gap-2">{count ? <span className="rounded-full bg-orange-50 px-2 py-0.5 text-xs text-orange-700">{count}</span> : null}<Icon n="expand_more" c="text-slate-400" /></span>
    </summary>
    <div className="mt-3 space-y-2">{children}</div>
  </details>;
}

function OptionList({ label, values, selected, onToggle, searchable = false }: {
  label: string; values: string[]; selected: string[]; onToggle: (value: string) => void; searchable?: boolean;
}) {
  const [search, setSearch] = useState('');
  const options = values.filter((value) => value.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  return <>
    {searchable && <Input aria-label={`Search ${label.toLowerCase()}`} placeholder={`Search ${label.toLowerCase()}…`} value={search} onChange={(event) => setSearch(event.target.value)} />}
    {!values.length ? <p className="text-xs text-slate-500">No {label.toLowerCase()} recorded on student profiles.</p> :
      <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
        {options.map((value) => <label key={value} className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5 accent-orange-500" checked={selected.includes(value)} onChange={() => onToggle(value)} />
          <span>{value}</span>
        </label>)}
        {!options.length && <p className="text-xs text-slate-500">No matches.</p>}
      </div>}
  </>;
}

function CandidateCard({ candidate, label, projectId, openPositions, alreadyInvited, onInvite, inviting }: {
  candidate: Recommendation; label?: string; projectId: string; openPositions?: number; alreadyInvited: string | undefined;
  onInvite: (id: string) => void; inviting: boolean;
}) {
  return <Card className="flex h-full flex-col gap-3 !p-4 shadow-sm">
    {label && <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-orange-700"><Icon n="auto_awesome" />{label}</p>}
    <div className="flex items-start gap-3">
      {candidate.avatar_url
        ? <img src={candidate.avatar_url} alt={`${candidate.name} profile`} className="h-12 w-12 rounded-full border border-slate-100 object-cover" />
        : <span aria-label={`${candidate.name} initials`} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-orange-100 font-semibold text-orange-800">{initials(candidate.name)}</span>}
      <div className="min-w-0 flex-1">
        <h3 className="truncate font-semibold text-slate-900">{candidate.name}</h3>
        <p className="truncate text-sm text-slate-500">{[candidate.college, candidate.department].filter(Boolean).join(' · ') || 'College or department not provided'}</p>
        {candidate.location && <p className="truncate text-xs text-slate-500">{candidate.location}</p>}
      </div>
      <Score v={candidate.score} />
    </div>
    {candidate.bio && <p className="line-clamp-2 text-sm text-slate-600">{candidate.bio}</p>}
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Skills</p>
      <div className="flex flex-wrap gap-1">{Object.entries(candidate.skills).map(([skill, level]) =>
        <Chip key={skill} tone={candidate.matching_skills?.includes(skill) ? 'green' : 'neutral'}>{skill} · {level}</Chip>)}
        {!Object.keys(candidate.skills).length && <span className="text-sm text-slate-500">No skills listed</span>}</div>
    </div>
    {candidate.score != null && <>
      <div className="flex flex-wrap gap-1">
        {candidate.matching_skills?.map((skill) => <Chip key={`match-${skill}`} tone="green">Match: {skill}</Chip>)}
        {candidate.missing_skills?.map((skill) => <Chip key={`missing-${skill}`} tone="yellow">Gap: {skill}</Chip>)}
        {candidate.matching_interests?.map((interest) => <Chip key={`interest-${interest}`} tone="orange">{interest}</Chip>)}
      </div>
      {candidate.explanation && <p className="text-sm text-slate-600">{candidate.explanation}</p>}
      {candidate.suggested_contribution && <p className="rounded-lg bg-orange-50 p-3 text-sm text-slate-700"><span className="font-semibold">Could contribute: </span>{candidate.suggested_contribution}</p>}
    </>}
    <div className="space-y-1 text-sm text-slate-600">
      <p><span className="font-medium text-slate-700">Interests:</span> {candidate.interests.length ? candidate.interests.join(', ') : 'Not provided'}</p>
      <p><span className="font-medium text-slate-700">Weekly availability:</span> {candidate.availability_hours == null ? 'Not provided' : `${candidate.availability_hours} hours`}</p>
      <p><span className="font-medium text-slate-700">Experience:</span> {candidate.experience_count ? `${candidate.experience_count} recorded ${candidate.experience_count === 1 ? 'project' : 'projects'}` : 'No experience listed'}</p>
      {candidate.experience.length > 0 && <ul className="space-y-1 pl-4 text-xs text-slate-500">
        {candidate.experience.slice(0, 3).map((item, index) => <li key={`${candidate.student_id}-exp-${index}`} className="list-disc">
          {item.title}{item.year ? ` · ${item.year}` : ''}{item.tech.length ? ` · ${item.tech.join(', ')}` : ''}
        </li>)}
      </ul>}
    </div>
    {projectId && <div className="mt-auto border-t border-slate-100 pt-3">
      {alreadyInvited
        ? <div className="flex items-center justify-between gap-2 text-sm"><span>Invitation</span><Chip tone={alreadyInvited === 'pending' ? 'yellow' : alreadyInvited === 'accepted' ? 'green' : 'neutral'}>{alreadyInvited === 'declined' ? 'Rejected' : alreadyInvited}</Chip></div>
        : <Btn className="w-full" disabled={inviting || openPositions === 0} onClick={() => onInvite(candidate.student_id)}>
          <Icon n="mail" />{openPositions === 0 ? 'No open positions' : inviting ? 'Sending…' : 'Invite to project'}
        </Btn>}
    </div>}
  </Card>;
}

export default function TeammateDiscovery() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [debouncedName, setDebouncedName] = useState('');
  const [page, setPage] = useState(1);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [requirementsText, setRequirementsText] = useState('');
  const [chatText, setChatText] = useState('');
  const [editingRequirements, setEditingRequirements] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [analysisResult, setAnalysisResult] = useState<AnalysisResponse | null>(null);
  const [recommendationError, setRecommendationError] = useState<Error | null>(null);
  const [requestPending, setRequestPending] = useState(false);
  const [sort, setSort] = useState<Filters['sort_by']>('match');
  const [sortOrder, setSortOrder] = useState<Filters['sort_order']>('desc');

  const filterOptions = useQuery<FilterOptions>({
    queryKey: ['teammate-filter-options'],
    queryFn: () => api<FilterOptions>('/students/filters'),
    staleTime: 60_000,
  });
  const projects = useQuery<Project[]>({
    queryKey: ['teammate-projects', userId],
    queryFn: () => q<Project[]>(supabase.from('projects')
      .select('id,title,short_description,description,problem_statement,category,open_positions')
      .eq('owner_id', userId).order('created_at', { ascending: false })),
  });
  const selectedProject = projects.data?.find((project) => project.id === selectedProjectId);
  const invitationQuery = useQuery<{ recipient_id: string; status: string; profiles?: { full_name: string }[] | null }[]>({
    queryKey: ['teammate-project-invitations', selectedProjectId, userId],
    enabled: Boolean(selectedProjectId),
    queryFn: () => q(supabase.from('collaboration_invitations')
      .select('recipient_id,status,profiles:recipient_id(full_name)').eq('project_id', selectedProjectId).eq('sender_id', userId)),
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedName(filters.q.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  useEffect(() => {
    if (!mobileFiltersOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMobileFiltersOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [mobileFiltersOpen]);

  useEffect(() => { setPage(1); }, [filters, sort]);

  useEffect(() => {
    if (selectedProject) setRequirementsText(descriptionFor(selectedProject));
    else if (!selectedProjectId) setRequirementsText('');
    setAnalysisResult(null);
  }, [selectedProjectId, selectedProject]);

  const params = useMemo(() => {
    const query = new URLSearchParams();
    if (debouncedName) query.set('q', debouncedName);
    if (filters.skills.length) query.set('skills', filters.skills.join(','));
    if (filters.skills.length) query.set('skill_mode', filters.skill_mode);
    if (filters.experience_level) query.set('experience_level', filters.experience_level);
    if (filters.colleges.length) query.set('college', filters.colleges.join(','));
    if (filters.departments.length) query.set('department', filters.departments.join(','));
    if (filters.interests.length) query.set('interests', filters.interests.join(','));
    if (filters.preferred_roles.length) query.set('preferred_roles', filters.preferred_roles.join(','));
    if (filters.locations.length) query.set('location', filters.locations.join(','));
    if (filters.availability_min) query.set('availability_min', filters.availability_min);
    if (filters.availability_max) query.set('availability_max', filters.availability_max);
    if (selectedProjectId) query.set('project_id', selectedProjectId);
    query.set('page', String(page));
    query.set('page_size', '12');
    query.set('sort_by', sort);
    query.set('sort_order', sortOrder);
    return query.toString();
  }, [debouncedName, filters, page, selectedProjectId, sort, sortOrder]);
  const directory = useQuery<DiscoveryResponse>({
    queryKey: ['teammate-directory', params],
    queryFn: () => api<DiscoveryResponse>(`/students/discover?${params}`),
    placeholderData: (previous) => previous,
  });
  const invitationStatuses = useMemo(() => new Map<string, string>((invitationQuery.data || []).map((invite) => [invite.recipient_id, invite.status])), [invitationQuery.data]);

  const toggle = (key: FilterKey, value: string) => {
    setFilters((current) => ({ ...current, [key]: current[key].includes(value) ? current[key].filter((item) => item !== value) : [...current[key], value] }));
  };
  const clearAll = () => { setFilters(INITIAL_FILTERS); setSort('match'); setSortOrder('desc'); setPage(1); };
  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters((current) => ({ ...current, [key]: value }));

  const runRecommendations = async (input: string, useSavedProject = false, replaceRequirements = false) => {
    if (requestPending) return;
    const trimmed = input.trim();
    if (!trimmed) return;
    const currentText = replaceRequirements ? trimmed : useSavedProject
      ? `${requirementsText.trim() || trimmed}${requirementsText.trim() && trimmed !== requirementsText.trim() ? `\n\nAdditional requirements: ${trimmed}` : ''}`
      : requirementsText.trim() ? `${requirementsText.trim()}\n\nAdditional requirements: ${trimmed}` : trimmed;
    if (currentText.length < 20) {
      setRecommendationError(new Error('Please describe your project in at least 20 characters.'));
      return;
    }
    setRequestPending(true);
    setRecommendationError(null);
    setAnalysisResult(null);
    setMessages((items) => [...items, { id: Date.now(), role: 'user', text: useSavedProject ? `Analyze ${selectedProject?.title || 'my project'} requirements` : trimmed }]);
    try {
      const result = selectedProjectId && useSavedProject
        ? await api<AnalysisResponse>(`/projects/${selectedProjectId}/recommendations/analyze?page=1&page_size=50`, {
          method: 'POST', body: JSON.stringify({ text: currentText }),
        })
        : await api<AnalysisResponse>('/students/recommendations', {
          method: 'POST', body: JSON.stringify({ text: currentText, page: 1, page_size: 50 }),
        });
      setRequirementsText(currentText);
      setAnalysisResult(result);
      setMessages((items) => [...items, { id: Date.now() + 1, role: 'assistant', analysis: result.analysis }]);
    } catch (error) {
      setRecommendationError(error instanceof Error ? error : new Error('Recommendations could not be loaded.'));
    } finally {
      setRequestPending(false);
    }
  };

  const onSend = async (event: FormEvent) => {
    event.preventDefault();
    const input = chatText;
    setChatText('');
    await runRecommendations(input, Boolean(selectedProjectId));
  };

  const inviteStudent = async (studentId: string) => {
    if (!selectedProject || !selectedProjectId) return;
    const { error } = await supabase.from('collaboration_invitations').insert({
      project_id: selectedProject.id, sender_id: userId, recipient_id: studentId,
      project_title: selectedProject.title, message: 'I think you would be a great fit for this project.',
    });
    if (error) throw new Error(error.code === '23505' ? 'An invitation for this student already exists.' : error.message);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teammate-project-invitations', selectedProjectId, userId] }),
      queryClient.invalidateQueries({ queryKey: ['myinvs'] }),
    ]);
  };

  const [invitingStudentId, setInvitingStudentId] = useState('');
  const [inviteError, setInviteError] = useState<Error | null>(null);
  const doInvite = async (studentId: string) => {
    setInvitingStudentId(studentId);
    setInviteError(null);
    try { await inviteStudent(studentId); }
    catch (error) { setInviteError(error instanceof Error ? error : new Error('Invitation could not be sent.')); }
    finally { setInvitingStudentId(''); }
  };

  const activeFilters = [
    ...filters.skills.map((value) => ({ key: 'skills' as const, value })),
    ...filters.colleges.map((value) => ({ key: 'colleges' as const, value })),
    ...filters.departments.map((value) => ({ key: 'departments' as const, value })),
    ...filters.interests.map((value) => ({ key: 'interests' as const, value })),
    ...filters.preferred_roles.map((value) => ({ key: 'preferred_roles' as const, value })),
    ...filters.locations.map((value) => ({ key: 'locations' as const, value })),
    ...(filters.experience_level ? [{ key: 'experience_level' as const, value: filters.experience_level }] : []),
    ...(filters.availability_min ? [{ key: 'availability_min' as const, value: `≥ ${filters.availability_min} h/week` }] : []),
    ...(filters.availability_max ? [{ key: 'availability_max' as const, value: `≤ ${filters.availability_max} h/week` }] : []),
    ...(filters.q ? [{ key: 'q' as const, value: `Name: ${filters.q}` }] : []),
  ];
  const removeFilter = (key: string, value: string) => {
    if (key === 'experience_level' || key === 'availability_min' || key === 'availability_max' || key === 'q') {
      setFilters((current) => ({ ...current, [key]: '' }));
    } else {
      setFilters((current) => ({ ...current, [key]: current[key as FilterKey].filter((item) => item !== value) }));
    }
  };

  const FilterPanel = <div className="space-y-1">
    <div className="mb-3 flex items-center justify-between">
      <h2 className="font-semibold text-slate-900">Filters</h2>
      <button type="button" className="text-sm font-medium text-orange-700 hover:text-orange-800" onClick={clearAll}>Clear all</button>
    </div>
    <label className="mb-3 flex flex-col gap-1.5 text-sm font-medium text-slate-700">Search by name
      <span className="relative"><Icon n="search" c="absolute left-3 top-3 text-slate-400" /><input value={filters.q} onChange={(event) => setFilter('q', event.target.value)} placeholder="Find a student…" className="w-full rounded-lg border border-slate-200 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100" /></span>
    </label>
    <Group title="Skills" count={filters.skills.length}>
      <OptionList label="Skills" values={filterOptions.data?.skills || []} selected={filters.skills} onToggle={(value) => toggle('skills', value)} searchable />
      <div className="grid grid-cols-2 gap-2 pt-1">
        {(['ANY', 'ALL'] as const).map((mode) => <label key={mode} className={`flex cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs ${filters.skill_mode === mode ? 'border-orange-300 bg-orange-50 text-orange-800' : 'border-slate-200 text-slate-600'}`}>
          <input type="radio" name="skill-mode" className="accent-orange-500" checked={filters.skill_mode === mode} onChange={() => setFilter('skill_mode', mode)} />
          {mode === 'ANY' ? 'Any selected' : 'All selected'}
        </label>)}
      </div>
    </Group>
    <Group title="College" count={filters.colleges.length}><OptionList label="Colleges" values={filterOptions.data?.colleges || []} selected={filters.colleges} onToggle={(value) => toggle('colleges', value)} /></Group>
    <Group title="Department" count={filters.departments.length}><OptionList label="Departments" values={filterOptions.data?.departments || []} selected={filters.departments} onToggle={(value) => toggle('departments', value)} /></Group>
    <Group title="Interests" count={filters.interests.length}><OptionList label="Interests" values={filterOptions.data?.interests || []} selected={filters.interests} onToggle={(value) => toggle('interests', value)} searchable /></Group>
    <Group title="Experience level">
      <div className="space-y-2">{['beginner', 'intermediate', 'advanced'].map((level) => <label key={level} className="flex items-center gap-2 text-sm capitalize text-slate-700">
        <input type="radio" name="experience-level" className="accent-orange-500" checked={filters.experience_level === level} onChange={() => setFilter('experience_level', level)} />{level}
      </label>)}
        {filters.experience_level && <button type="button" className="text-xs text-orange-700" onClick={() => setFilter('experience_level', '')}>Clear experience level</button>}
      </div>
    </Group>
    <Group title="Weekly availability">
      <p className="text-xs leading-5 text-slate-500">Student profiles store weekly hours, not weekday, weekend, or real-time availability.</p>
      <div className="grid grid-cols-2 gap-2">
        <Input aria-label="Minimum weekly hours" type="number" min="0" max="80" placeholder="Min hours" value={filters.availability_min} onChange={(event) => setFilter('availability_min', event.target.value)} />
        <Input aria-label="Maximum weekly hours" type="number" min="0" max="80" placeholder="Max hours" value={filters.availability_max} onChange={(event) => setFilter('availability_max', event.target.value)} />
      </div>
    </Group>
    <Group title="Preferred roles" count={filters.preferred_roles.length}><OptionList label="Preferred roles" values={filterOptions.data?.preferred_roles || []} selected={filters.preferred_roles} onToggle={(value) => toggle('preferred_roles', value)} searchable /></Group>
    <Group title="Location" count={filters.locations.length}><OptionList label="Locations" values={filterOptions.data?.locations || []} selected={filters.locations} onToggle={(value) => toggle('locations', value)} searchable /></Group>
  </div>;

  const recItems = analysisResult?.items || [];
  const recHighlights = selectHighlights(recItems);
  const recById = useMemo(() => new Map(recItems.map((item) => [item.student_id, item])), [recItems]);
  const directoryItems = directory.data?.items || [];

  return <div className="min-h-full bg-slate-50 text-slate-900">
    <header className="mb-6 flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="mb-1 text-sm font-semibold uppercase tracking-[0.16em] text-orange-700">Team discovery</p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-950">Find your teammates</h1>
        <p className="mt-1 text-slate-600">Turn a project idea into a balanced, real team.</p></div>
      <button type="button" className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold shadow-sm lg:hidden" aria-expanded={mobileFiltersOpen} onClick={() => setMobileFiltersOpen(true)}>
        <Icon n="tune" /> Filters{activeFilters.length > 0 && <span className="rounded-full bg-orange-100 px-2 text-orange-800">{activeFilters.length}</span>}
      </button>
    </header>

    <div className="grid items-start gap-6 lg:grid-cols-[270px_minmax(0,1fr)]">
      <aside className="sticky top-4 hidden max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:block" aria-label="Student filters">
        {FilterPanel}
      </aside>

      <main className="min-w-0 space-y-8">
        <Card className="overflow-hidden !p-0 shadow-sm">
          <div className="bg-gradient-to-r from-orange-50 via-white to-white p-5 sm:p-7">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><Icon n="auto_awesome" /></span>
              <div><h2 className="text-xl font-bold text-slate-950">Describe your ideal team</h2>
                <p className="mt-1 text-sm text-slate-600">Tell us what you’re building. AI will help find the right people.</p></div>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <Select label="Use an existing project" value={selectedProjectId} onChange={setSelectedProjectId}
                options={[['', 'Describe a new project'], ...(projects.data || []).map((project) => [project.id, project.title] as [string, string])]} />
              {selectedProject && <div className="flex items-end text-xs text-slate-500">Saved description loaded from your project</div>}
            </div>
            {projects.error && <div className="mt-3"><ErrorBox error={projects.error} /></div>}
          </div>

          <div className="space-y-4 border-t border-slate-100 bg-white p-4 sm:p-6">
            <div className="max-h-64 space-y-3 overflow-y-auto rounded-xl bg-slate-50 p-4" aria-live="polite">
              {!messages.length && <div className="max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Example</p>
                <p className="mt-1 rounded-xl rounded-tl-sm border border-slate-200 bg-white p-3 text-sm leading-6 text-slate-700">
                  I need 3 students for an AI healthcare project. One should know Python and ML, one React, and one backend development.
                </p>
              </div>}
              {messages.map((message) => message.role === 'user'
                ? <div key={message.id} className="ml-auto max-w-2xl rounded-xl rounded-tr-sm bg-orange-600 p-3 text-sm leading-6 text-white">{message.text}</div>
                : <div key={message.id} className="max-w-2xl rounded-xl rounded-tl-sm border border-slate-200 bg-white p-4">
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800"><Icon n="auto_awesome" c="text-orange-600" />Requirements summary</p>
                  <pre className="whitespace-pre-wrap font-sans text-sm leading-6 text-slate-600">{message.analysis ? summaryFor(message.analysis) : ''}</pre>
                  {message.analysis && message.analysis.required_skills.length > 0 && <div className="mt-3 flex flex-wrap gap-1">{message.analysis.required_skills.map((skill) => <Chip key={skill.name} tone="green">{skill.name} · {Math.round(skill.importance * 100)}%</Chip>)}</div>}
                </div>)}
              {requestPending && <div className="flex items-center gap-2 text-sm text-slate-500" role="status"><span className="h-2 w-2 animate-pulse rounded-full bg-orange-500" />Gemini is analyzing requirements and ranking available students…</div>}
            </div>
            {editingRequirements && <label className="block text-sm font-medium text-slate-700">Edit project requirements
              <textarea value={requirementsText} onChange={(event) => setRequirementsText(event.target.value)} rows={5} maxLength={6000} className="mt-1 w-full resize-y rounded-xl border border-slate-200 p-3 text-sm leading-6 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100" />
            </label>}
            {selectedProject && !editingRequirements && <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
              <p className="mb-1 font-semibold text-slate-800">Saved project description</p><p className="line-clamp-3 whitespace-pre-wrap">{requirementsText || 'This project has no saved description yet.'}</p>
            </div>}
            <form onSubmit={onSend} className="flex flex-col gap-2 sm:flex-row">
              <label className="sr-only" htmlFor="teammate-chat-input">Describe or refine your team requirements</label>
              <input id="teammate-chat-input" value={chatText} onChange={(event) => setChatText(event.target.value)} placeholder="Describe or refine your ideal team…" maxLength={2000} className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-100" />
              <Btn type="submit" disabled={requestPending || !chatText.trim()}><Icon n="send" />Send</Btn>
            </form>
            <div className="flex flex-wrap items-center gap-2">
              <Btn disabled={requestPending || !(selectedProjectId ? requirementsText : (requirementsText || chatText)).trim()} onClick={() => void runRecommendations(requirementsText || chatText, Boolean(selectedProjectId), true)}>
                <Icon n="search" />{requestPending ? 'Finding your team…' : 'Find My Team'}
              </Btn>
              {selectedProjectId && <span className="text-xs text-slate-500">Analyzes the saved project with your latest edits.</span>}
              <button type="button" className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100" onClick={() => setEditingRequirements((value) => !value)}>
                <Icon n={editingRequirements ? 'check' : 'edit'} /> {editingRequirements ? 'Done editing' : 'Edit requirements'}
              </button>
              <button type="button" className="ml-auto rounded-lg px-3 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100" onClick={() => {
                setMessages([]); setAnalysisResult(null); setRecommendationError(null); setChatText('');
                setRequirementsText(selectedProject ? descriptionFor(selectedProject) : '');
              }}><Icon n="delete_sweep" /> Clear conversation</button>
            </div>
            {FOLLOW_UPS.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Follow-up suggestions">
              {FOLLOW_UPS.map((suggestion) => <button key={suggestion} type="button" disabled={requestPending || !requirementsText.trim()} onClick={() => void runRecommendations(suggestion, Boolean(selectedProjectId))}
                className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 transition hover:border-orange-300 hover:bg-orange-50 disabled:opacity-50">{suggestion}</button>)}
            </div>}
            <ErrorBox error={recommendationError} />
            {selectedProjectId && invitationQuery.error && <ErrorBox error={invitationQuery.error} />}
          </div>
        </Card>

        <section aria-labelledby="recommendations-title">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div><p className="text-sm font-semibold uppercase tracking-wide text-orange-700">AI recommendations</p>
              <h2 id="recommendations-title" className="text-2xl font-bold text-slate-950">People who fit your team</h2>
              <p className="mt-1 text-sm text-slate-600">{analysisResult ? `Ranked from ${analysisResult.total} discoverable profiles using your requirements.` : 'Describe a project above to get Gemini-backed recommendations.'}</p></div>
            {analysisResult && <Score v={analysisResult.items[0]?.score} />}
          </div>
          {requestPending && !analysisResult && <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((item) => <div key={item} className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />)}</div>}
          {analysisResult && recHighlights.length > 0 && <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{recHighlights.map((highlight) =>
            <CandidateCard key={highlight.key} candidate={highlight.item} label={highlight.label} projectId={selectedProjectId}
              openPositions={selectedProject?.open_positions} alreadyInvited={invitationStatuses.get(highlight.item.student_id)}
              onInvite={(id) => void doInvite(id)} inviting={invitingStudentId === highlight.item.student_id} />)}</div>}
          {analysisResult && !analysisResult.items.length && <Empty icon="person_search" title="No teammate matches yet" hint="Try changing the requirements or broadening your filters." />}
          {inviteError && <div className="mt-3"><ErrorBox error={inviteError} /></div>}
          {selectedProjectId && invitationQuery.data && invitationQuery.data.length > 0 && <details className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
            <summary className="cursor-pointer font-semibold text-slate-800">Invitation history ({invitationQuery.data.length})</summary>
            <ul className="mt-3 divide-y divide-slate-100">{invitationQuery.data.map((invite) => {
                        return <li key={invite.recipient_id} className="flex items-center justify-between gap-3 py-2 text-sm"><span>{invite.profiles?.[0]?.full_name || invite.recipient_id}</span><Chip tone={invite.status === 'pending' ? 'yellow' : invite.status === 'accepted' ? 'green' : 'neutral'}>{invite.status === 'declined' ? 'Rejected' : invite.status}</Chip></li>;
            })}</ul>
          </details>}
        </section>

        <section aria-labelledby="directory-title">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div><p className="text-sm font-semibold uppercase tracking-wide text-slate-500">Student directory</p>
              <h2 id="directory-title" className="text-2xl font-bold text-slate-950">All discoverable students</h2>
              <p className="mt-1 text-sm text-slate-600">{directory.data ? `${directory.data.total} students match your filters` : 'Browse real student profiles and refine with filters.'}</p></div>
            <div className="flex items-center gap-2">
              <Select label="Sort by" value={sort} onChange={(value) => { setSort(value as Filters['sort_by']); setSortOrder(value === 'match' ? 'desc' : 'asc'); }} options={[
                ['match', 'Best match'], ['name', 'Name'], ['availability', 'Weekly hours'], ['experience', 'Experience'],
              ]} />
              <Btn v="ghost" aria-label={`Sort ${sortOrder === 'asc' ? 'descending' : 'ascending'}`} title={`Currently ${sortOrder === 'asc' ? 'ascending' : 'descending'}`} onClick={() => setSortOrder((value) => value === 'asc' ? 'desc' : 'asc')}>
                <Icon n={sortOrder === 'asc' ? 'arrow_upward' : 'arrow_downward'} />
              </Btn>
            </div>
          </div>

          {activeFilters.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Active filters">
            {activeFilters.map((filter) => <button key={`${filter.key}:${filter.value}`} type="button" onClick={() => removeFilter(filter.key, filter.value)} className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-3 py-1 text-xs font-medium text-orange-800 hover:bg-orange-100">
              {filter.value}<span aria-hidden="true">×</span><span className="sr-only">Remove filter {filter.value}</span>
            </button>)}
            <button type="button" className="text-xs font-medium text-slate-500 underline" onClick={clearAll}>Clear all</button>
          </div>}

          {filterOptions.error && <ErrorBox error={filterOptions.error} />}
          {directory.error && <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <span>{directory.error.message}</span><Btn v="ghost" onClick={() => void directory.refetch()}>Retry</Btn>
          </div>}
          {directory.isLoading && <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((item) => <div key={item} className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />)}</div>}
          {!directory.isLoading && !directory.error && !directoryItems.length && <Empty icon="person_search" title="No students found" hint="Try clearing one or more filters. Students are only shown when real profiles are discoverable." action={<Btn v="ghost" onClick={clearAll}>Clear filters</Btn>} />}
          {directoryItems.length > 0 && <div className="grid gap-4 md:grid-cols-2">
            {directoryItems.map((student) => {
              const matched = recById.get(student.student_id) || student.match;
              const cardCandidate: Recommendation = {
                ...student,
                ...matched,
                score: matched?.score,
                matching_skills: matched?.matching_skills || [],
                missing_skills: matched?.missing_skills || [],
                matching_optional_skills: matched?.matching_optional_skills || [],
                missing_optional_skills: matched?.missing_optional_skills || [],
                matching_interests: matched?.matching_interests || [],
                matching_roles: matched?.matching_roles || [],
                relevant_experience: matched?.relevant_experience || [],
                breakdown: matched?.breakdown || {},
                suggested_contribution: matched?.suggested_contribution || '',
                explanation: matched?.explanation || '',
              };
              return <CandidateCard key={student.student_id} candidate={cardCandidate}
              projectId={selectedProjectId} openPositions={selectedProject?.open_positions}
              alreadyInvited={invitationStatuses.get(student.student_id)} onInvite={(id) => void doInvite(id)}
              inviting={invitingStudentId === student.student_id} />;
            })}
          </div>}
          {directory.data && directory.data.total_pages > 1 && <div className="mt-6 flex items-center justify-center gap-3">
            <Btn v="ghost" disabled={page <= 1 || directory.isFetching} onClick={() => setPage((value) => value - 1)}>Previous</Btn>
            <span className="text-sm text-slate-600">Page {directory.data.page} of {directory.data.total_pages}</span>
            <Btn v="ghost" disabled={!directory.data.has_next || directory.isFetching} onClick={() => setPage((value) => value + 1)}>Next</Btn>
          </div>}
        </section>
      </main>
    </div>

    {mobileFiltersOpen && <div className="fixed inset-0 z-50 bg-slate-950/40 lg:hidden" role="presentation" onClick={() => setMobileFiltersOpen(false)}>
      <aside className="ml-auto h-full w-[min(90vw,360px)] overflow-y-auto bg-white p-5 shadow-2xl" aria-label="Student filters" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">Filter students</h2><button type="button" aria-label="Close filters" onClick={() => setMobileFiltersOpen(false)} className="rounded-lg p-2 hover:bg-slate-100"><Icon n="close" /></button></div>
        {FilterPanel}
        <Btn className="mt-5 w-full" onClick={() => setMobileFiltersOpen(false)}>Show {directory.data?.total ?? 'all'} students</Btn>
      </aside>
    </div>}
  </div>;
}
