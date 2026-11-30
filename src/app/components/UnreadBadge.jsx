// Red "unread chats" badge for the Chat Monitor item in the Admin / Staff sidebars.
export default function UnreadBadge({ count, onDark }) {
    if (!count) return null;
    return (<span className="ml-auto flex items-center gap-1.5">
      <span className={`w-2 h-2 rounded-full ${onDark ? 'bg-white' : 'bg-red-500'}`}/>
      <span className={`min-w-[22px] h-[22px] px-1.5 rounded-full text-xs font-bold flex items-center justify-center ${onDark ? 'bg-white text-red-600' : 'bg-red-500 text-white'}`}>
        {count > 99 ? '99+' : count}
      </span>
    </span>);
}
