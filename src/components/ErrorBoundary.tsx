import React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let readable = 'Ocorreu um erro inesperado ao carregar a plataforma.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed?.error) {
        readable = `Erro de permissão ou conexão: ${parsed.error}`;
      }
    } catch {
      if (error.message) readable = error.message;
    }
    return { hasError: true, message: readable };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FAF6FC] p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-[#EFE6F2] p-8 text-center shadow-sm">
            <h2 className="text-xl font-bold text-[#2E0B46] mb-2">Ops! Algo deu errado</h2>
            <p className="text-sm text-[#5C4B68] mb-6">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl bg-[#4A0E78] text-white text-sm font-semibold hover:bg-[#5B1491] transition-colors"
            >
              Recarregar página
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
