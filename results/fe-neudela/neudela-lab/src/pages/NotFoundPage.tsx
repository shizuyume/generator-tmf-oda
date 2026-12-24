import { Link } from 'react-router-dom';
import PageTitle from '../components/PageTitle';
import { TEXT } from '../text';

/** An address this app does not have: an old bookmark, or a link that lost a part. */
export default function NotFoundPage() {
  return (
    <div className="lab-page">
      <header>
        <PageTitle className="lab-page__title">{TEXT.notFound.title}</PageTitle>
        <p className="lab-page__subtitle">{TEXT.notFound.body}</p>
      </header>
      <p><Link className="dt-link lab-back-home" to="/">{TEXT.notFound.home}</Link></p>
    </div>
  );
}
