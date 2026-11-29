import React from 'react';
import { useParams, Navigate, Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Container,
  Typography,
  Breadcrumbs,
  Link as MuiLink,
  Paper,
  Button,
  Divider
} from '@mui/material';
import SEOHead from 'components/SEOHead';
import { getBlogPost } from 'seo/blogData';
import { normalizeCanonicalUrl } from 'seo/seoConfig';

/**
 * Minimal inline Markdown: **bold** and [text](url).
 * Returns React nodes so no raw HTML is ever injected.
 */
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Split on **bold** and [text](url), keeping the delimiters.
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  parts.forEach((part, index) => {
    if (!part) return;
    const key = `${keyPrefix}-${index}`;
    const boldMatch = /^\*\*([^*]+)\*\*$/.exec(part);
    if (boldMatch) {
      nodes.push(<strong key={key}>{boldMatch[1]}</strong>);
      return;
    }
    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (linkMatch) {
      const href = linkMatch[2];
      const isInternal = href.startsWith('/');
      nodes.push(
        isInternal ? (
          <MuiLink key={key} component={RouterLink} to={href}>
            {linkMatch[1]}
          </MuiLink>
        ) : (
          <MuiLink key={key} href={href}>
            {linkMatch[1]}
          </MuiLink>
        )
      );
      return;
    }
    nodes.push(part);
  });
  return nodes;
}

/**
 * Minimal block Markdown for blog posts: ### headings, numbered lists,
 * bullet lists and paragraphs. The previous implementation replaced
 * blank lines with <br/> first, which broke heading matching and left
 * raw "###" and "**" markers visible in the rendered page.
 */
function renderContent(content: string): React.ReactNode[] {
  const blocks = content.trim().split(/\n\s*\n/);
  return blocks.map((block, blockIndex) => {
    const key = `block-${blockIndex}`;
    const trimmed = block.trim();
    if (trimmed.startsWith('### ')) {
      return (
        <Typography key={key} variant="h3" component="h3" sx={{ mt: 4, mb: 2, fontWeight: 'bold', fontSize: '1.5rem' }}>
          {renderInline(trimmed.slice(4).trim(), key)}
        </Typography>
      );
    }
    const lines = trimmed.split('\n').map((line) => line.trim());
    if (lines.every((line) => /^\d+\.\s+/.test(line))) {
      return (
        <Box
          key={key}
          component="ol"
          sx={{ pl: 4, mb: 2.5, listStyleType: 'decimal' }}
        >
          {lines.map((line, lineIndex) => (
            <li key={`${key}-${lineIndex}`}>
              {renderInline(line.replace(/^\d+\.\s+/, ''), `${key}-${lineIndex}`)}
            </li>
          ))}
        </Box>
      );
    }
    if (lines.every((line) => line.startsWith('- '))) {
      return (
        <Box
          key={key}
          component="ul"
          sx={{ pl: 4, mb: 2.5, listStyleType: 'disc' }}
        >
          {lines.map((line, lineIndex) => (
            <li key={`${key}-${lineIndex}`}>
              {renderInline(line.slice(2), `${key}-${lineIndex}`)}
            </li>
          ))}
        </Box>
      );
    }
    return (
      <Typography key={key} sx={{ mb: 2.5 }}>
        {renderInline(trimmed.replace(/\n/g, ' '), key)}
      </Typography>
    );
  });
}

export default function BlogPost() {
  const { slug } = useParams<{ slug: string }>();
  const post = slug ? getBlogPost(slug) : undefined;

  if (!post) {
    return <Navigate to="/404" replace />;
  }

  const canonicalUrl = normalizeCanonicalUrl(`/blog/${post.slug}`);

  const breadcrumbs = [
    { name: 'Home', item: normalizeCanonicalUrl('/') },
    { name: 'Blog', item: normalizeCanonicalUrl('/blog') },
    { name: post.title, item: canonicalUrl }
  ];

  return (
    <Container maxWidth="md" sx={{ py: 6 }}>
      <SEOHead
        title={`${post.title} | ConvertingHub Blog`}
        description={post.description}
        canonicalUrl={canonicalUrl}
        keywords={post.keywords}
        breadcrumbs={breadcrumbs}
        schemaType="Article"
      />

      <Breadcrumbs sx={{ mb: 3 }}>
        <MuiLink
          component={RouterLink}
          to="/"
          color="inherit"
          underline="hover"
        >
          Home
        </MuiLink>
        <MuiLink
          component={RouterLink}
          to="/blog"
          color="inherit"
          underline="hover"
        >
          Blog
        </MuiLink>
        <Typography color="text.primary" noWrap sx={{ maxWidth: 300 }}>
          {post.title}
        </Typography>
      </Breadcrumbs>

      <Typography variant="h3" component="h1" fontWeight="bold" gutterBottom>
        {post.title}
      </Typography>
      <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 4 }}>
        Published on {post.date} by {post.author}
      </Typography>

      <Divider sx={{ mb: 4 }} />

      <Box
        sx={{
          fontSize: '1.1rem',
          lineHeight: 1.8,
          color: 'text.primary',
          '& h3': { mt: 4, mb: 2, fontWeight: 'bold', fontSize: '1.5rem' },
          '& p': { mb: 2.5 },
          '& ul, & ol': { pl: 3, mb: 2.5 }
        }}
      >
        {renderContent(post.content)}
      </Box>

      {post.toolLink && (
        <Paper
          elevation={0}
          sx={{
            p: 4,
            mt: 6,
            borderRadius: 3,
            backgroundColor: 'action.hover',
            border: '1px solid',
            borderColor: 'divider',
            textAlign: 'center'
          }}
        >
          <Typography variant="h6" fontWeight="bold" gutterBottom>
            Try {post.toolName || 'Tool'} Now
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Fast, secure, and free online file conversion tool.
          </Typography>
          <Button
            component={RouterLink}
            to={post.toolLink}
            variant="contained"
            color="primary"
            size="large"
            sx={{ borderRadius: 2 }}
          >
            Open {post.toolName || 'Tool'}
          </Button>
        </Paper>
      )}
    </Container>
  );
}
