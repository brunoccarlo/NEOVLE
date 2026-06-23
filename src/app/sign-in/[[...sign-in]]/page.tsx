import { SignIn } from '@clerk/nextjs';

export default function Page() {
  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-[#0d0e12] p-4">
      <div className="w-full max-w-md">
        <SignIn
          appearance={{
            variables: {
              colorPrimary: '#6366f1',
              colorBackground: '#1a1c23',
            },
            elements: {
              card: 'border border-gray-800 shadow-2xl rounded-2xl',
              headerTitle: 'text-2xl font-bold tracking-tight',
              socialButtonsBlockButton: 'border border-gray-700 hover:bg-gray-800',
              socialButtonsBlockButtonText: 'text-gray-300 font-medium',
              dividerLine: 'bg-gray-800',
              dividerText: 'text-gray-500 bg-[#1a1c23]',
              formFieldLabel: 'text-gray-300 font-semibold',
              formFieldInput: 'border border-gray-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-lg',
              footerActionLink: 'text-indigo-400 hover:text-indigo-300 font-semibold',
            },
          }}
        />
      </div>
    </main>
  );
}
