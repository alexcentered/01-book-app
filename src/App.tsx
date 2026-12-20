import { lazy } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './screens/Home';
import Library from './screens/Library';
import { useTheme } from './lib/hooks';

const Activate = lazy(() => import('./screens/Activate'));
const Add = lazy(() => import('./screens/Add'));
const BookDetail = lazy(() => import('./screens/BookDetail'));
const Authors = lazy(() => import('./screens/Authors'));
const AuthorDetail = lazy(() => import('./screens/AuthorDetail'));
const Events = lazy(() => import('./screens/Events'));
const EventDetail = lazy(() => import('./screens/EventDetail'));
const EventEdit = lazy(() => import('./screens/EventEdit'));
const Preorders = lazy(() => import('./screens/Preorders'));
const Me = lazy(() => import('./screens/Me'));
const RelationshipMap = lazy(() => import('./screens/RelationshipMap'));
const ImportExport = lazy(() => import('./screens/ImportExport'));
const Settings = lazy(() => import('./screens/Settings'));
const Notes = lazy(() => import('./screens/Notes'));
const Lineups = lazy(() => import('./screens/Lineups'));
const Planner = lazy(() => import('./screens/Planner'));

export default function App() {
  useTheme();
  return (
    <HashRouter>
      <Routes>
        <Route path="activate/:invite/:key" element={<Activate />} />
        <Route path="activate/*" element={<Activate />} />
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="library" element={<Library />} />
          <Route path="add" element={<Add />} />
          <Route path="book/:id" element={<BookDetail />} />
          <Route path="authors" element={<Authors />} />
          <Route path="author/:id" element={<AuthorDetail />} />
          <Route path="events" element={<Events />} />
          <Route path="events/lineups" element={<Lineups />} />
          <Route path="events/planner" element={<Planner />} />
          <Route path="event/new" element={<EventEdit />} />
          <Route path="event/:id" element={<EventDetail />} />
          <Route path="event/:id/edit" element={<EventEdit />} />
          <Route path="preorders" element={<Preorders />} />
          <Route path="me" element={<Me />} />
          <Route path="map" element={<RelationshipMap />} />
          <Route path="io" element={<ImportExport />} />
          <Route path="settings" element={<Settings />} />
          <Route path="notes" element={<Notes />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
