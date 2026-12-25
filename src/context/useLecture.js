import { createContext, useContext } from 'react';

export const LectureContext = createContext();

export const useLecture = () => {
  const context = useContext(LectureContext);
  if (!context) {
    throw new Error('useLecture must be used within a LectureProvider');
  }
  return context;
};
