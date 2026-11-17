import React, { createContext, useContext, useState } from 'react';
import { AppRole, DatabaseRole } from '../types';

interface RoleContextType {
  currentAppRole: AppRole;
  currentDbRole: DatabaseRole;
  setAppRole: (role: AppRole) => void;
  setDbRole: (role: DatabaseRole) => void;
}

const RoleContext = createContext<RoleContextType>({
  currentAppRole: 'DBA Administrator',
  currentDbRole: 'dba_admin',
  setAppRole: () => {},
  setDbRole: () => {},
});

export const RoleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentAppRole, setCurrentAppRole] = useState<AppRole>('DBA Administrator');
  const [currentDbRole, setCurrentDbRole] = useState<DatabaseRole>('dba_admin');

  const handleSetAppRole = (role: AppRole) => {
    setCurrentAppRole(role);
    // Automatically synchronize default database role context
    switch (role) {
      case 'DBA Administrator':
        setCurrentDbRole('dba_admin');
        break;
      case 'Auditor':
        setCurrentDbRole('audit_readonly');
        break;
      case 'Application User':
        setCurrentDbRole('app_readwrite');
        break;
      case 'System Developer':
        setCurrentDbRole('dba_admin');
        break;
    }
  };

  return (
    <RoleContext.Provider value={{
      currentAppRole,
      currentDbRole,
      setAppRole: handleSetAppRole,
      setDbRole: setCurrentDbRole
    }}>
      {children}
    </RoleContext.Provider>
  );
};

export const useRole = () => useContext(RoleContext);
