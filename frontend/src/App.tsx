import { ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/auth';
import Shell from './components/Shell';
import { ErrorBox, Spinner } from './components/ui';
import { Landing, Auth } from './pages/Public';
import { Notifications } from './pages/Shared';
import { Dashboard, Profile, Explore, ProjectDetail, Teammates, MyProjects, NewProject, ManageProject, Applications, MyTeams, Classrooms } from './pages/Student';
import { OrgDashboard, NewClassroom, ClassroomDetail, SessionPage } from './pages/Organizer';

function Guard({ role, children }: { role: 'student' | 'organizer'; children: ReactNode }) {
  const { session, profile, loading, profileError } = useAuth();
  if (loading) return <Spinner />;
  if (!session) return <Navigate to="/auth" replace />;
  if (!profile) return profileError ? <ErrorBox error={profileError} /> : <Spinner />;
  if (profile.role !== role) return <Navigate to={profile.role === 'organizer' ? '/org' : '/app'} replace />;
  return <>{children}</>;
}
export default function App() {
  return <BrowserRouter><Routes>
    <Route path="/" element={<Landing />} /><Route path="/auth" element={<Auth />} />
    <Route path="/app" element={<Guard role="student"><Shell kind="student" /></Guard>}>
      <Route index element={<Dashboard />} /><Route path="onboarding" element={<Profile onboarding />} /><Route path="profile" element={<Profile />} />
      <Route path="explore" element={<Explore />} /><Route path="explore/:id" element={<ProjectDetail />} /><Route path="teammates" element={<Teammates />} />
      <Route path="projects" element={<MyProjects />} /><Route path="projects/new" element={<NewProject />} /><Route path="projects/:id" element={<ManageProject />} />
      <Route path="applications" element={<Applications />} /><Route path="teams" element={<MyTeams />} /><Route path="classrooms" element={<Classrooms />} /><Route path="notifications" element={<Notifications />} /></Route>
    <Route path="/org" element={<Guard role="organizer"><Shell kind="org" /></Guard>}>
      <Route index element={<OrgDashboard />} /><Route path="classrooms/new" element={<NewClassroom />} /><Route path="classrooms/:id" element={<ClassroomDetail />} />
      <Route path="sessions/:id" element={<SessionPage />} /><Route path="notifications" element={<Notifications />} /></Route>
    <Route path="*" element={<Navigate to="/" replace />} /></Routes></BrowserRouter>;
}
