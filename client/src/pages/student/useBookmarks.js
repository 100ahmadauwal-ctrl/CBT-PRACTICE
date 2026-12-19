import { useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { toast } from '../../store/ui';

/** Save or remove a question from bookmarks. Returns the new bookmarked state. */
export function useToggleBookmark() {
  const qc = useQueryClient();
  return async (questionId, bookmarked) => {
    try {
      if (bookmarked) await api.delete(`/bookmarks/${questionId}`);
      else await api.post('/bookmarks', { questionId });
      qc.invalidateQueries({ queryKey: ['bookmarks'] });
      toast.success(bookmarked ? 'Removed from bookmarks.' : 'Saved to bookmarks.');
      return !bookmarked;
    } catch (err) {
      toast.error(errorMessage(err));
      return bookmarked;
    }
  };
}
