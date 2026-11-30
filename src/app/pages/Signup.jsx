import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { toast } from 'sonner';
import { UserPlus } from 'lucide-react';
import { useSubmitLock } from '../hooks/useSubmitLock';
export default function Signup() {
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const navigate = useNavigate();
    const { signup } = useAuth();
    const [handleSubmit, loading] = useSubmitLock(async (e) => {

        if (!firstName.trim() || !lastName.trim() || !email || !password || !confirmPassword) {
            toast.error('Please fill in all fields');
            return;
        }
        if (password !== confirmPassword) {
            toast.error('Passwords do not match');
            return;
        }
        if (password.length < 6) {
            toast.error('Password must be at least 6 characters');
            return;
        }
        
        const result = await signup({ firstName, lastName, email, password });

        // The account is created on the verification page, after the emailed code is entered.
        if (result.needsVerification) {
            navigate(`/verify-email?${new URLSearchParams({ email: result.email })}`);
        } else if (result.success) {
            navigate('/');
        }
    });
    
    return (<div className="min-h-[calc(100vh-400px)] flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 bg-gray-50">
      <div className="max-w-md w-full space-y-8">
        <div className="text-center">
          <div className="flex justify-center mb-4">
            <div className="bg-[#D4A843] p-3 rounded-full">
              <UserPlus className="w-8 h-8 text-white"/>
            </div>
          </div>
          <h2 className="text-3xl sm:text-4xl font-bold mb-2">Create Account</h2>
          <p className="text-gray-600">Join Mama & Co. today</p>
        </div>

        <form className="mt-8 space-y-6 bg-white p-5 sm:p-8 rounded-lg shadow-md" onSubmit={handleSubmit}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="first-name" className="block text-sm font-medium mb-2">
                  First Name
                </label>
                <input id="first-name" name="first-name" type="text" autoComplete="given-name" required value={firstName} onChange={(e) => setFirstName(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#D4A843] focus:border-transparent outline-none" placeholder="John"/>
              </div>
              <div>
                <label htmlFor="last-name" className="block text-sm font-medium mb-2">
                  Last Name
                </label>
                <input id="last-name" name="last-name" type="text" autoComplete="family-name" required value={lastName} onChange={(e) => setLastName(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#D4A843] focus:border-transparent outline-none" placeholder="Doe"/>
              </div>
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium mb-2">
                Email Address
              </label>
              <input id="email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#D4A843] focus:border-transparent outline-none" placeholder="your@email.com"/>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium mb-2">
                Password
              </label>
              <input id="password" name="password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#D4A843] focus:border-transparent outline-none" placeholder="••••••••"/>
            </div>

            <div>
              <label htmlFor="confirm-password" className="block text-sm font-medium mb-2">
                Confirm Password
              </label>
              <input id="confirm-password" name="confirm-password" type="password" autoComplete="new-password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#D4A843] focus:border-transparent outline-none" placeholder="••••••••"/>
            </div>
          </div>

          <div className="flex items-center">
            <input id="terms" name="terms" type="checkbox" required className="h-4 w-4 text-[#D4A843] focus:ring-[#D4A843] border-gray-300 rounded"/>
            <label htmlFor="terms" className="ml-2 block text-sm text-gray-700">
              I agree to the{' '}
              <a href="#" className="text-[#D4A843] hover:text-[#D4A843]">
                Terms and Conditions
              </a>
            </label>
          </div>

          <div>
            <button type="submit" disabled={loading} className="w-full bg-[#D4A843] hover:bg-[#B8923A] text-white py-3 rounded-md transition-colors font-medium disabled:opacity-50">
              {loading ? 'Creating Account...' : 'Create Account'}
            </button>
          </div>

          <div className="text-center">
            <p className="text-sm text-gray-600">
              Already have an account?{' '}
              <Link to="/login" className="font-medium text-[#D4A843] hover:text-[#D4A843]">
                Sign in
              </Link>
            </p>
          </div>
        </form>

        <div className="text-center">
          <Link to="/" className="text-sm text-gray-600 hover:text-gray-900">
            ← Back to Home
          </Link>
        </div>
      </div>
    </div>);
}
